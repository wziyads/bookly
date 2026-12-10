import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const VET_OWNER = uid(40);
const NEW_OWNER = uid(41);
const CUST_P = uid(42); // the customer who deletes the account
const CUST_Q = uid(43); // another one, who deletes a pet first
for (const [u, phone] of [[VET_OWNER, null], [NEW_OWNER, null], [CUST_P, '+966500000066'], [CUST_Q, '+966500000088']]) {
  await db.query('insert into auth.users (id, phone) values ($1, $2)', [u, phone]);
}
await db.query(`update profiles set full_name = 'Vet Owner' where id = $1`, [VET_OWNER]);
await db.query(`update profiles set full_name = 'Customer P', gender = 'male' where id = $1`, [CUST_P]);
await db.query(`update profiles set full_name = 'Customer Q', gender = 'male' where id = $1`, [CUST_Q]);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.query(`update profiles set phone = '+966500000055' where id = $1`, [F.CUST_F]);

// A listed pet clinic: two vets in the men's section, one in the women's; a check-up and a size-priced grooming.
const CLINIC = (await db.query(
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, vet_licence, serves, status,
     closes_for_prayer, slot_interval_min, min_notice_min, max_days_ahead)
   values ($1, 'pet_clinic', 'Clinic', $2, '1010000040', 'VET-1', 'men', 'approved', false, 30, 0, 36500) returning id`,
  [VET_OWNER, F.BURAYDAH])).rows[0].id;
const section = async g => (await db.query('select id from sections where business_id = $1 and gender = $2', [CLINIC, g])).rows[0].id;
const SEC_M = await section('male');
const SEC_F = await section('female');
const staff = async (sec, name, gender) => (await db.query(
  `insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, $3, $4, false) returning id`,
  [CLINIC, sec, name, gender])).rows[0].id;
const V1 = await staff(SEC_M, 'V1', 'male');
const V2 = await staff(SEC_M, 'V2', 'male');
const VF = await staff(SEC_F, 'VF', 'female');
const service = async (sec, name, dur, price) => (await db.query(
  `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, $3, $4, $5) returning id`,
  [CLINIC, sec, name, dur, price])).rows[0].id;
const CHECKUP = await service(SEC_M, 'Check-up', 30, 100);
const CHECKUP_F = await service(SEC_F, 'Check-up F', 30, 100);
const GROOM = await service(SEC_M, 'Grooming', 60, 50);
await db.query(`update services set size_prices = '{"small": 50, "medium": 70, "large": 90}' where id = $1`, [GROOM]);
for (const [s, v] of [[V1, CHECKUP], [V1, GROOM], [V2, GROOM], [VF, CHECKUP_F]]) {
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [s, v]);
}
for (const s of [V1, V2, VF]) {
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '09:00', '18:00')`, [s]);
}

const rls = p => assert.rejects(p, e => /row-level security|permission denied/.test(e.message));
const violates = (p, what) => assert.rejects(p, e => e.message.includes(what));
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const addPet = (who, p = {}) => as(db, who,
  `insert into pets (name, species, breed, birth_date, sex, weight_kg, size) values ($1, $2, $3, $4, $5, $6, $7) returning *`,
  [p.name ?? 'Misho', p.species ?? 'cat', p.breed ?? null, p.birth ?? null, p.sex ?? 'unknown', p.weight ?? null,
    p.size === undefined ? 'small' : p.size]);
const book = async (who, svc, start, o = {}) => (await as(db, who,
  'select create_booking($1, $2, $3, $4, $5, $6, p_pet_id => $7) as id',
  [svc, ry(start), o.staff ?? null, o.name ?? null, o.phone ?? null, o.gender ?? null, o.pet ?? null])).rows[0].id;
const bookingRow = id => one(
  `select pet_id, person_name, for_self, person_phone, person_gender::text, price::float as price, status::text, notes, booked_by
     from bookings where id = $1`, [id]);

// Two pets of Customer M (a small cat and a large dog) and one of Customer F, kept across tests.
const CAT = (await addPet(F.CUST_M, { name: 'Misho', species: 'cat', breed: 'Shirazi', birth: '2024-03-01', sex: 'female', weight: 4.2, size: 'small' })).rows[0].id;
const DOG = (await addPet(F.CUST_M, { name: 'Rex', species: 'dog', size: 'large', sex: 'male' })).rows[0].id;
const F_PET = (await addPet(F.CUST_F, { name: 'Loulou', species: 'bird', size: 'small' })).rows[0].id;

beforeEach(async () => {
  await db.exec(`delete from notifications; delete from package_uses; delete from packages; delete from bookings;
    delete from storage.objects; delete from storage_cleanup;`);
  await db.query('update staff set profile_id = null where business_id = $1', [CLINIC]);
});

// ---------------------------------------------------------------- category and licence
test('the pet clinic category', async () => {
  assert.deepEqual(await one(`select name_ar, name_en, sort_order from categories where slug = 'pet_clinic'`),
    { name_ar: 'عيادة بيطرية وتجميل', name_en: 'Pet clinic & grooming', sort_order: 4 });
});

const signUp = (who, cat, licence, serves = 'men') => as(db, who,
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, vet_licence)
   values ($1, $2, 'New', $3, '1010123456', $4, $5) returning id, vet_licence, serves::text, status::text`,
  [who, cat, F.BURAYDAH, serves, licence]);

test('a pet clinic signs up only with a valid licence, stored plain; it serves everyone', async () => {
  for (const bad of [null, '', '   ', 'AB', 'A'.repeat(31), 'VET#12', 'رخصة123']) {
    await expectCode(signUp(NEW_OWNER, 'pet_clinic', bad), 'invalid_licence');
  }
  const { id, ...r } = (await signUp(NEW_OWNER, 'pet_clinic', ' vet-١٢٣/45 ', 'men')).rows[0];
  assert.deepEqual(r, { vet_licence: 'vet-123/45', serves: 'both', status: 'pending' });
  const genders = (await db.query('select gender::text g from sections where business_id = $1 order by gender', [id])).rows.map(x => x.g);
  assert.deepEqual(genders, ['male', 'female']);
  assert.equal((await signUp(NEW_OWNER, 'pet_clinic', 'A1/2-B3'.padEnd(30, '0'))).rows[0].vet_licence.length, 30);
});

test('a pet clinic cannot be saved without a valid licence, and after approval the licence is locked', async () => {
  const id = (await signUp(NEW_OWNER, 'pet_clinic', 'VET-77')).rows[0].id;
  for (const bad of [null, '', 'x', 'VET 77 ##']) {
    await expectCode(as(db, NEW_OWNER, 'update businesses set vet_licence = $2 where id = $1', [id, bad]), 'invalid_licence');
  }
  await as(db, NEW_OWNER, `update businesses set vet_licence = ' VET-78 ' where id = $1`, [id]);
  assert.equal((await one('select vet_licence from businesses where id = $1', [id])).vet_licence, 'VET-78');
  await as(db, NEW_OWNER, `update businesses set description = 'Hello' where id = $1`, [id]); // other edits are untouched
  await db.query(`update businesses set status = 'approved' where id = $1`, [id]);
  await expectCode(as(db, NEW_OWNER, `update businesses set vet_licence = 'VET-79' where id = $1`, [id]), 'forbidden');
  await expectCode(as(db, NEW_OWNER, `update businesses set serves = 'men' where id = $1`, [id]), 'forbidden');
  // server-side tooling may correct it, but never to an invalid licence
  await expectCode(db.query(`update businesses set vet_licence = '' where id = $1`, [id]), 'invalid_licence');
  await db.query(`update businesses set vet_licence = 'VET-80' where id = $1`, [id]);
  assert.equal((await one('select vet_licence, serves::text from businesses where id = $1', [id])).serves, 'both');
});

test('other categories cannot set a licence', async () => {
  await expectCode(signUp(NEW_OWNER, 'barber', 'VET-1'), 'invalid');
  assert.equal((await signUp(NEW_OWNER, 'barber', '  ')).rows[0].vet_licence, null);
  assert.equal((await signUp(NEW_OWNER, 'spa', null, 'women')).rows[0].serves, 'women');
  await expectCode(as(db, F.OWNER, `update businesses set vet_licence = 'VET-1' where id = $1`, [F.BARBER]), 'invalid');
  await expectCode(db.query(`update businesses set vet_licence = 'VET-1' where id = $1`, [F.BARBER]), 'invalid');
  // a registration for men only cannot turn into a pet clinic (its sections cannot follow)
  const pending = (await signUp(NEW_OWNER, 'barber', null)).rows[0].id;
  await expectCode(as(db, NEW_OWNER, `update businesses set category_slug = 'pet_clinic' where id = $1`, [pending]), 'invalid_licence');
  await expectCode(as(db, NEW_OWNER, `update businesses set category_slug = 'pet_clinic', vet_licence = 'VET-5' where id = $1`,
    [pending]), 'forbidden');
  // and a pet clinic that becomes something else gives up its licence
  const clinic = (await signUp(NEW_OWNER, 'pet_clinic', 'VET-6')).rows[0].id;
  await expectCode(as(db, NEW_OWNER, `update businesses set category_slug = 'spa' where id = $1`, [clinic]), 'invalid');
  await as(db, NEW_OWNER, `update businesses set category_slug = 'spa', vet_licence = null where id = $1`, [clinic]);
});

test('the admin list shows the licence', async () => {
  const rows = (await as(db, F.ADMIN, 'select business_id, vet_licence, cr_number from admin_businesses()')).rows;
  assert.equal(rows.find(r => r.business_id === CLINIC).vet_licence, 'VET-1');
  assert.equal(rows.find(r => r.business_id === F.BARBER).vet_licence, null);
});

// ---------------------------------------------------------------- pets
test('pet profiles: the owner keeps them, with checked values', async () => {
  const p = (await addPet(F.CUST_M, { name: '  Bisbis ', breed: '  ', weight: 0.05 })).rows[0];
  assert.equal(p.owner_id, F.CUST_M);
  assert.equal(p.name, 'Bisbis');
  assert.equal(p.breed, null);
  assert.equal(p.sex, 'unknown');
  try {
    await expectCode(addPet(F.CUST_M, { name: '   ' }), 'name_required');
    await expectCode(addPet(F.CUST_M, { name: 'x'.repeat(41) }), 'too_long');
    await expectCode(addPet(F.CUST_M, { breed: 'x'.repeat(41) }), 'too_long');
    await expectCode(addPet(F.CUST_M, { birth: '2999-01-01' }), 'invalid');
    await violates(addPet(F.CUST_M, { species: 'fish' }), 'check constraint');
    await violates(addPet(F.CUST_M, { sex: 'x' }), 'check constraint');
    await violates(addPet(F.CUST_M, { size: 'huge' }), 'check constraint');
    await violates(addPet(F.CUST_M, { size: null }), 'null value');
    await violates(addPet(F.CUST_M, { weight: 0.04 }), 'check constraint');
    await violates(addPet(F.CUST_M, { weight: 150.01 }), 'check constraint');
    await as(db, F.CUST_M, `update pets set weight_kg = 150, birth_date = (now() at time zone 'Asia/Riyadh')::date where id = $1`, [p.id]);
    // the photo lives at <owner>/<pet>.jpg and nowhere else
    for (const bad of [`${F.CUST_F}/${p.id}.jpg`, `${F.CUST_M}/${CAT}.jpg`, `${F.CUST_M}/${p.id}.png`, `x/${F.CUST_M}/${p.id}.jpg`]) {
      await expectCode(as(db, F.CUST_M, 'update pets set photo_path = $2 where id = $1', [p.id, bad]), 'invalid');
    }
    await as(db, F.CUST_M, 'update pets set photo_path = $2 where id = $1', [p.id, `${F.CUST_M}/${p.id}.jpg`]);
  } finally { await db.query('delete from pets where id = $1', [p.id]); }
});

test('up to 20 pets per account', async () => {
  try {
    for (let i = 0; i < 17; i++) await addPet(F.CUST_F, { name: `P${i}` }); // Loulou + 17 = 18
    await addPet(F.CUST_F, { name: 'P18' });
    await addPet(F.CUST_F, { name: 'P19' });
    await expectCode(addPet(F.CUST_F, { name: 'P20' }), 'too_many_pets');
  } finally { await db.query(`delete from pets where owner_id = $1 and name like 'P%'`, [F.CUST_F]); }
});

test("someone else's pet cannot be read or changed; a clinic never reads pets directly", async () => {
  assert.equal((await as(db, F.CUST_F, 'select * from pets where id = $1', [CAT])).rows.length, 0);
  assert.deepEqual((await as(db, F.CUST_F, 'select id from pets')).rows.map(r => r.id), [F_PET]);
  assert.equal((await as(db, F.CUST_F, `update pets set name = 'Stolen' where id = $1`, [CAT])).affectedRows, 0);
  assert.equal((await as(db, F.CUST_F, 'delete from pets where id = $1', [CAT])).affectedRows, 0);
  assert.equal((await one('select name from pets where id = $1', [CAT])).name, 'Misho');
  await rls(as(db, F.CUST_F, `insert into pets (owner_id, name, species, size) values ($1, 'X', 'cat', 'small')`, [F.CUST_M]));
  await rls(as(db, F.CUST_F, 'update pets set owner_id = $2 where id = $1 returning id', [F_PET, F.CUST_M]).then(r => {
    if (!r.rows.length) throw new Error('row-level security');
  }));
  await rls(as(db, null, 'select * from pets'));
  await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { pet: CAT });
  for (const who of [VET_OWNER, F.ADMIN, F.OWNER]) {
    assert.equal((await as(db, who, 'select * from pets')).rows.length, 0, who);
  }
  // the policies read the caller once per statement, not per row
  const pol = await one(`select qual, with_check from pg_policies where tablename = 'pets' and policyname = 'pets_owner'`);
  assert.ok(pol.qual.includes('( SELECT auth.uid()') && pol.with_check.includes('( SELECT auth.uid()'), JSON.stringify(pol));
  for (const p of ['pets_read', 'pets_delete']) {
    const q = (await one(`select qual from pg_policies where schemaname = 'storage' and policyname = $1`, [p])).qual;
    assert.ok(q.includes('( SELECT auth.uid()'), `${p}: ${q}`);
  }
});

test('pet photos: a private bucket; the owner writes only their own pets\' files and reads only their folder', async () => {
  assert.deepEqual(await one(`select public, file_size_limit::int as size, allowed_mime_types from storage.buckets where id = 'pets'`),
    { public: false, size: 5242880, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] });
  const put = (who, name) => as(db, who, `insert into storage.objects (bucket_id, name) values ('pets', $1) returning id`, [name]);
  const sees = async (who, name) => (await as(db, who, `select 1 from storage.objects where bucket_id = 'pets' and name = $1`, [name])).rows.length;
  const mine = `${F.CUST_M}/${CAT}.jpg`;
  await put(F.CUST_M, mine);
  await rls(put(F.CUST_M, `${F.CUST_M}/other.jpg`));
  await rls(put(F.CUST_M, `${F.CUST_M}/${F_PET}.jpg`));
  await rls(put(F.CUST_F, `${F.CUST_M}/${CAT}.jpg`));
  await rls(put(F.CUST_F, `${F.CUST_F}/${CAT}.jpg`));
  await rls(put(null, mine));
  await rls(as(db, F.CUST_M, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [mine]));
  assert.equal(await sees(F.CUST_M, mine), 1);
  for (const who of [F.CUST_F, VET_OWNER, F.ADMIN, null]) assert.equal(await sees(who, mine), 0, String(who));
  assert.equal((await as(db, F.CUST_F, `delete from storage.objects where bucket_id = 'pets' and name = $1`, [mine])).affectedRows, 0);
  assert.equal((await as(db, F.CUST_F, 'delete from storage.objects')).affectedRows, 0);
  assert.equal((await as(db, F.CUST_M, `update storage.objects set name = $2 where bucket_id = 'pets' and name = $1`,
    [mine, mine])).affectedRows, 1);
  assert.equal((await as(db, F.CUST_M, `delete from storage.objects where bucket_id = 'pets' and name = $1`, [mine])).affectedRows, 1);
});

// ---------------------------------------------------------------- booking for a pet
test('a pet clinic service needs a pet; a barber refuses one', async () => {
  await expectCode(book(F.CUST_M, CHECKUP, '2030-01-06 09:00'), 'pet_required');
  await expectCode(book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { name: 'Misho', gender: 'male' }), 'pet_required');
  await expectCode(book(F.CUST_M, F.HAIRCUT, '2030-01-06 09:00', { staff: F.S1, pet: CAT }), 'invalid');
  await expectCode(book(F.CUST_M, F.MASSAGE_M, '2030-01-06 11:00', { pet: CAT }), 'invalid');
  assert.equal((await one('select count(*)::int n from bookings')).n, 0);
});

test('only the owner may book their pet', async () => {
  await expectCode(book(F.CUST_F, CHECKUP_F, '2030-01-06 09:00', { pet: CAT }), 'not_your_pet');
  await expectCode(book(F.CUST_F, CHECKUP_F, '2030-01-06 09:00', { pet: uid(999) }), 'not_your_pet');
  await expectVisitorRefused(as(db, null, 'select create_booking($1, $2, p_pet_id => $3)', [CHECKUP, ry('2030-01-06 09:00'), CAT]));
});

test("a pet booking stores the pet's name, the booker's phone and the booker's gender, whatever the caller passes", async () => {
  const id = await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { pet: CAT, name: 'Someone', phone: '0500000099', gender: 'female' });
  assert.deepEqual(await bookingRow(id), {
    pet_id: CAT, person_name: 'Misho', for_self: false, person_phone: '+966500000044', person_gender: 'male', price: 100,
    status: 'confirmed', notes: '', booked_by: F.CUST_M,
  });
});

test("at a pet clinic the booker's gender does not matter: every service for every booker; a spa still separates", async () => {
  const slots = async (svc, g) => (await as(db, F.CUST_F, 'select * from slots_on_date($1, $2, $3)', [svc, '2030-01-06', g])).rows.length;
  // a service in the men's section is offered to a woman and to a profile without a gender
  assert.ok(await slots(CHECKUP, 'female') > 0);
  assert.ok(await slots(CHECKUP, null) > 0);
  assert.ok(await slots(CHECKUP_F, 'male') > 0);
  assert.equal(await slots(CHECKUP, 'female'), await slots(CHECKUP, 'male'));
  const f = await book(F.CUST_F, CHECKUP, '2030-01-06 10:00', { pet: F_PET });
  assert.equal((await bookingRow(f)).person_gender, 'female');
  // a profile without a gender books its pet; the booking stores no gender
  const x = (await addPet(F.CUST_NOGENDER, { name: 'Kiki' })).rows[0].id;
  try {
    const n = await book(F.CUST_NOGENDER, CHECKUP, '2030-01-06 11:00', { pet: x, gender: 'male' });
    assert.equal((await bookingRow(n)).person_gender, null);
  } finally {
    await db.exec('delete from notifications; delete from bookings;');
    await db.query('delete from pets where id = $1', [x]);
  }
  // a clinic's service cannot ask for same-gender staff: the flag is stored off (a spa's is stored on)
  await as(db, VET_OWNER, 'update services set same_gender_staff = true where id = $1', [CHECKUP]);
  assert.equal((await one('select same_gender_staff from services where id = $1', [CHECKUP])).same_gender_staff, false);
  const flagged = (await as(db, VET_OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price, same_gender_staff)
    values ($1, $2, 'Flagged', 30, 10, true) returning id, same_gender_staff`, [CLINIC, SEC_M])).rows[0];
  assert.equal(flagged.same_gender_staff, false);
  await db.query('delete from services where id = $1', [flagged.id]);
  // other categories are unchanged: a spa's men's-section massage is not offered to a woman, and needs a gender
  assert.equal(await slots(F.MASSAGE_M, 'female'), 0);
  assert.equal(await slots(F.MASSAGE_M, null), 0);
  assert.ok(await slots(F.MASSAGE_M, 'male') > 0);
  await expectCode(book(F.CUST_F, F.MASSAGE_M, '2030-01-06 11:00'), 'gender_section');
  await expectCode(book(F.CUST_NOGENDER, F.MASSAGE_M, '2030-01-06 11:00'), 'gender_required');
});

test("a clinic's staff keep the gender they are given: a female vet in the men's section does its services and walk-ins", async () => {
  const vet = (await as(db, VET_OWNER, `insert into staff (business_id, section_id, name, gender, show_photo)
    values ($1, $2, 'Dr Noura', 'female', false) returning id, gender::text`, [CLINIC, SEC_M])).rows[0];
  try {
    assert.equal(vet.gender, 'female');
    await as(db, VET_OWNER, 'insert into staff_services (staff_id, service_id) values ($1, $2)', [vet.id, CHECKUP]);
    await as(db, VET_OWNER, `update staff set title = 'Vet' where id = $1`, [vet.id]);
    const w = (await as(db, VET_OWNER, 'select create_walk_in($1, $2, $3, $4) as id', [CHECKUP, vet.id, ry('2030-01-06 15:00'), 'Bella'])).rows[0].id;
    assert.equal((await one('select staff_id from bookings where id = $1', [w])).staff_id, vet.id);
  } finally {
    await db.query('delete from bookings where staff_id = $1', [vet.id]);
    await db.query('delete from staff where id = $1', [vet.id]);
  }
  // other categories still tie a staff member's gender to the section
  await expectCode(as(db, F.OWNER2, `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'X', 'female')`,
    [F.SPA, F.SPA_M]), 'gender_section');
  // a spa registration that becomes a clinic keeps its services' same-gender flag; it no longer counts at the clinic
  const biz = (await signUp(NEW_OWNER, 'spa', null, 'both')).rows[0].id;
  const sec = (await db.query(`select id from sections where business_id = $1 and gender = 'male'`, [biz])).rows[0].id;
  const svc = (await as(db, NEW_OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price)
    values ($1, $2, 'Check', 30, 50) returning id, same_gender_staff`, [biz, sec])).rows[0];
  assert.equal(svc.same_gender_staff, true);
  await as(db, NEW_OWNER, `update businesses set category_slug = 'pet_clinic', vet_licence = 'VET-9' where id = $1`, [biz]);
  await db.query(`update businesses set status = 'approved', closes_for_prayer = false, min_notice_min = 0, max_days_ahead = 36500
    where id = $1`, [biz]);
  const noura = (await as(db, NEW_OWNER, `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'Noura', 'female')
    returning id`, [biz, sec])).rows[0].id;
  await as(db, NEW_OWNER, 'insert into staff_services (staff_id, service_id) values ($1, $2)', [noura, svc.id]);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '09:00', '18:00')`, [noura]);
  await as(db, NEW_OWNER, 'select create_walk_in($1, $2, $3, $4)', [svc.id, noura, ry('2030-01-06 15:00'), 'Max']);
  await book(F.CUST_M, svc.id, '2030-01-06 09:00', { staff: noura, pet: CAT });
});

test("discovery: women find a clinic whose services are all in the men's section, with its 'from' price and next free time; a spa still separates", async () => {
  const c2 = (await db.query(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, vet_licence, serves, status,
       closes_for_prayer, slot_interval_min, min_notice_min, max_days_ahead)
     values ($1, 'pet_clinic', 'Clinic Two', $2, '1010000041', 'VET-2', 'both', 'approved', false, 30, 0, 36500) returning id`,
    [VET_OWNER, F.BURAYDAH])).rows[0].id;
  const sec = (await db.query(`select id from sections where business_id = $1 and gender = 'male'`, [c2])).rows[0].id;
  const vet = (await db.query(`insert into staff (business_id, section_id, name, gender) values ($1, $2, 'V', 'male') returning id`,
    [c2, sec])).rows[0].id;
  for (const [name, price] of [['Check', 80], ['Groom', 50]]) {
    const s = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, $3, 30, $4)
      returning id`, [c2, sec, name, price])).rows[0].id;
    if (name === 'Groom') await db.query(`update services set size_prices = '{"small": 40, "medium": 60, "large": 90}' where id = $1`, [s]);
    await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [vet, s]);
  }
  for (let wd = 0; wd < 7; wd++) {
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, '00:00', '23:30')`, [vet, wd]);
  }
  const search = async (cat, g, day = null) => (await as(db, null,
    'select business_id, min_price::float as min_price from search_businesses(p_category => $1, p_person_gender => $2, p_day => $3)',
    [cat, g, day])).rows;
  const next = async (ids, g) => (await as(db, null, 'select business_id from next_free_slots($1::uuid[], $2, 14)', [ids, g])).rows;
  for (const g of ['female', 'male', null]) {
    assert.deepEqual((await search('pet_clinic', g)).find(r => r.business_id === c2), { business_id: c2, min_price: 40 }, String(g));
  }
  assert.ok((await search('pet_clinic', 'female', '2030-01-06')).some(r => r.business_id === c2));
  assert.deepEqual(await next([c2], 'female'), [{ business_id: c2 }]);
  assert.deepEqual(await next([c2], null), [{ business_id: c2 }]);
  // a clinic with one section (a men's business that the team turned into a clinic) is listed for women too
  const c3 = (await db.query(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status, closes_for_prayer)
     values ($1, 'barber', 'Clinic Three', $2, '1010000042', 'men', 'approved', false) returning id`, [VET_OWNER, F.BURAYDAH])).rows[0].id;
  const sec3 = (await db.query('select id from sections where business_id = $1', [c3])).rows;
  assert.equal(sec3.length, 1);
  await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'Check', 30, 70)`,
    [c3, sec3[0].id]);
  await db.query(`update businesses set category_slug = 'pet_clinic', vet_licence = 'VET-3' where id = $1`, [c3]);
  assert.equal((await db.query('select count(*)::int n from sections where business_id = $1', [c3])).rows[0].n, 1);
  assert.deepEqual((await search('pet_clinic', 'female')).find(r => r.business_id === c3), { business_id: c3, min_price: 70 });
  // a spa with only its men's massage is not offered to women
  await db.query('update services set active = false where id = $1', [F.MASSAGE_F]);
  try {
    assert.equal((await search('spa', 'female')).length, 0);
    assert.equal((await search('spa', 'female', '2030-01-06')).length, 0);
    assert.deepEqual(await search('spa', 'male'), [{ business_id: F.SPA, min_price: 200 }]);
    assert.deepEqual(await next([F.SPA], 'female'), []);
    assert.deepEqual(await next([F.SPA], null), []);
    assert.deepEqual(await next([F.SPA], 'male'), [{ business_id: F.SPA }]);
  } finally { await db.query('update services set active = true where id = $1', [F.MASSAGE_F]); }
});

test('size prices: a small cat and a large dog pay differently for the same grooming; no size prices, the price', async () => {
  const cat = await book(F.CUST_M, GROOM, '2030-01-06 10:00', { staff: V1, pet: CAT });
  const dog = await book(F.CUST_M, GROOM, '2030-01-06 10:00', { staff: V2, pet: DOG }); // two pets at once is fine
  assert.equal((await bookingRow(cat)).price, 50);
  assert.equal((await bookingRow(dog)).price, 90);
  const mid = (await addPet(CUST_P, { name: 'Mid', size: 'medium' })).rows[0].id;
  try {
    assert.equal((await bookingRow(await book(CUST_P, GROOM, '2030-01-06 12:00', { pet: mid }))).price, 70);
  } finally {
    await db.query('delete from bookings where pet_id = $1', [mid]);
    await db.query('delete from pets where id = $1', [mid]);
  }
  assert.equal((await bookingRow(await book(F.CUST_M, CHECKUP, '2030-01-06 14:00', { pet: CAT }))).price, 100);
});

test('the same pet cannot be in two places at once', async () => {
  await book(F.CUST_M, GROOM, '2030-01-06 10:00', { staff: V1, pet: CAT });
  await expectCode(book(F.CUST_M, GROOM, '2030-01-06 10:30', { staff: V2, pet: CAT }), 'person_busy');
  await book(F.CUST_M, GROOM, '2030-01-06 10:30', { staff: V2, pet: DOG });
  // a pet is its own profile, not its name: another pet called Misho, or a guest called Misho, is someone else
  await db.exec('delete from notifications; delete from bookings;');
  const twin = (await addPet(F.CUST_M, { name: 'misho ' })).rows[0].id;
  try {
    await book(F.CUST_M, GROOM, '2030-01-06 10:00', { staff: V1, pet: CAT });
    await book(F.CUST_M, GROOM, '2030-01-06 10:00', { staff: V2, pet: twin });
    await book(F.CUST_M, F.HAIRCUT, '2030-01-06 10:00', { staff: F.S1, name: 'Misho', gender: 'male' });
  } finally {
    await db.exec('delete from notifications; delete from bookings;');
    await db.query('delete from pets where id = $1', [twin]);
  }
});

test("the clinic reads the booked pet's basics through its bookings; nobody else does", async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, V2]);
  const id = await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { staff: V1, pet: CAT });
  const range = [CLINIC, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')];
  const sql = 'select * from business_bookings($1, $2, $3)';
  const r = (await as(db, VET_OWNER, sql, range)).rows.find(x => x.id === id);
  assert.deepEqual(
    { pet_id: r.pet_id, pet_species: r.pet_species, pet_breed: r.pet_breed, pet_size: r.pet_size, pet_sex: r.pet_sex,
      birth: r.pet_birth_date.toISOString().slice(0, 10), person_name: r.person_name, person_phone: r.person_phone },
    { pet_id: CAT, pet_species: 'cat', pet_breed: 'Shirazi', pet_size: 'small', pet_sex: 'female', birth: '2024-03-01',
      person_name: 'Misho', person_phone: '+966500000044' });
  // a colleague who is not this booking's vet sees that it is a pet, not its details (as with the person's name)
  const c = (await as(db, F.STAFF_USER, sql, range)).rows.find(x => x.id === id);
  assert.deepEqual([c.pet_id, c.pet_species, c.pet_breed, c.pet_size, c.pet_sex, c.pet_birth_date, c.person_name],
    [CAT, null, null, null, null, null, null]);
  await expectCode(as(db, F.OWNER, sql, range), 'forbidden');
  await expectCode(as(db, F.CUST_M, sql, range), 'forbidden');
  // the booker's own list carries the pet
  const mine = (await as(db, F.CUST_M, 'select id, pet_id, person_name, for_self from my_bookings()')).rows;
  assert.deepEqual(mine.find(x => x.id === id), { id, pet_id: CAT, person_name: 'Misho', for_self: false });
});

test("a pet booking messages the booker as their own booking (no 'booked for you' text to their own phone)", async () => {
  const id = await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { pet: CAT });
  const sms = (await db.query(`select kind::text, user_id, phone from notifications where booking_id = $1 and channel = 'sms'
    order by kind`, [id])).rows;
  assert.deepEqual(sms.map(s => `${s.kind}:${s.user_id}:${s.phone}`).sort(), [
    `booking_confirmed:${F.CUST_M}:+966500000044`, `reminder_24h:${F.CUST_M}:+966500000044`, `reminder_2h:${F.CUST_M}:+966500000044`,
  ]);
  const push = (await db.query(`select kind::text, user_id from notifications where booking_id = $1 and channel = 'push'`, [id])).rows;
  assert.ok(push.some(p => p.kind === 'booking_confirmed' && p.user_id === F.CUST_M));
  assert.ok(push.some(p => p.kind === 'new_booking' && p.user_id === VET_OWNER));
  // the business is told by the pet's name only
  const nb = (await one(`select id from notifications where booking_id = $1 and kind = 'new_booking'`, [id])).id;
  assert.match(bare((await one('select body from _notif_text($1, now())', [nb])).body), /^Misho: /);
  await as(db, VET_OWNER, `select set_booking_status($1, 'cancelled_by_business')`, [id]);
  assert.deepEqual((await db.query(`select user_id, phone from notifications where booking_id = $1 and kind = 'cancelled_by_business'
    and channel = 'sms'`, [id])).rows, [{ user_id: F.CUST_M, phone: '+966500000044' }]);
});

test("a pet visit uses the owner's package for that service", async () => {
  const pkg = (await as(db, VET_OWNER, 'select save_package($1, $2, $3, $4, $5) as id', [CLINIC, '0500000044', 'Customer M', GROOM, 3])).rows[0].id;
  const id = await book(F.CUST_M, GROOM, '2030-01-06 10:00', { pet: DOG });
  await db.query(`update bookings set status = 'completed' where id = $1`, [id]);
  assert.equal((await one('select sessions_used from packages where id = $1', [pkg])).sessions_used, 1);
  assert.equal((await one('select count(*)::int n from package_uses where booking_id = $1', [id])).n, 1);
});

test("a clinic's client is the owner: two pets, one client under the owner's name; the history keeps each pet", async () => {
  await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { pet: CAT });
  await book(F.CUST_M, GROOM, '2030-01-06 10:00', { pet: DOG });
  const clients = (await as(db, VET_OWNER, 'select * from business_clients($1)', [CLINIC])).rows;
  assert.deepEqual(clients.map(c => [c.phone, c.name, c.upcoming]), [['+966500000044', 'Customer M', 2]]);
  assert.equal((await as(db, VET_OWNER, 'select * from business_clients($1, $2)', [CLINIC, 'customer m'])).rows.length, 1);
  // each visit keeps the pet's name, with its species
  const hist = (await as(db, VET_OWNER, 'select person_name, pet_id, pet_species from client_history($1, $2)',
    [CLINIC, '0500000044'])).rows;
  assert.deepEqual(hist.map(h => [h.person_name, h.pet_id, h.pet_species]), [['Rex', DOG, 'dog'], ['Misho', CAT, 'cat']]);
  // without a name on the profile, the client keeps the visit's name (the existing rule)
  await db.query(`update profiles set full_name = '' where id = $1`, [F.CUST_F]);
  try {
    await book(F.CUST_F, CHECKUP_F, '2030-01-06 11:00', { pet: F_PET });
    const c = (await as(db, VET_OWNER, 'select * from business_clients($1)', [CLINIC])).rows.find(x => x.phone === '+966500000055');
    assert.equal(c.name, 'Loulou');
  } finally { await db.query(`update profiles set full_name = 'Customer F' where id = $1`, [F.CUST_F]); }
});

// ---------------------------------------------------------------- size prices on services
test('size prices: all three or none, 0 to 10,000 each, pet clinics only; the listed price is the lowest', async () => {
  const set = (who, svc, v) => as(db, who, 'update services set size_prices = $2::jsonb where id = $1', [svc, v === null ? null : JSON.stringify(v)]);
  for (const bad of [{ small: 50, medium: 70 }, { small: 50, large: 90 }, { small: 50, medium: 70, large: 90, xl: 100 }, { small: -1, medium: 70, large: 90 },
    { small: 50, medium: 70, large: 10000.01 }, { small: 10001, medium: 70, large: 90 }, { small: 50, medium: 10001, large: 90 },
    { small: '50', medium: 70, large: 90 }, { small: 'abc', medium: 70, large: 90 },
    { small: 50.555, medium: 70, large: 90 }, [50, 70, 90], 50]) {
    // refused by the size-price check (or, for a negative one copied to the price, by the price check)
    await violates(set(VET_OWNER, GROOM, bad), 'violates check constraint "services_');
  }
  await set(VET_OWNER, GROOM, { small: 60, medium: 80, large: 10000 });
  assert.deepEqual(await one('select price::float as price, size_prices from services where id = $1', [GROOM]),
    { price: 60, size_prices: { small: 60, medium: 80, large: 10000 } });
  await set(VET_OWNER, GROOM, { small: 0, medium: 70, large: 90 });
  assert.equal((await one('select price::float as price from services where id = $1', [GROOM])).price, 0);
  await set(VET_OWNER, CHECKUP, null);
  assert.equal((await one('select price::float as price from services where id = $1', [CHECKUP])).price, 100);
  await expectCode(set(F.OWNER, F.HAIRCUT, { small: 10, medium: 20, large: 30 }), 'invalid');
  await expectCode(as(db, F.OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price, size_prices)
    values ($1, $2, 'X', 30, 10, '{"small": 1, "medium": 2, "large": 3}')`, [F.BARBER, F.BARBER_SECTION]), 'invalid');
  await db.query(`update services set size_prices = '{"small": 50, "medium": 70, "large": 90}' where id = $1`, [GROOM]);
});

// ---------------------------------------------------------------- deletion
test("deleting a pet queues its photo; its bookings keep the pet's name only", async () => {
  const p = (await addPet(F.CUST_M, { name: 'Temp' })).rows[0].id;
  const path = `${F.CUST_M}/${p}.jpg`;
  await as(db, F.CUST_M, 'update pets set photo_path = $2 where id = $1', [p, path]);
  const id = await book(F.CUST_M, CHECKUP, '2030-01-06 09:00', { pet: p });
  await as(db, F.CUST_M, 'delete from pets where id = $1', [p]);
  assert.deepEqual(await one('select bucket, path from storage_cleanup where path = $1', [path]), { bucket: 'pets', path });
  const b = await bookingRow(id);
  assert.deepEqual([b.pet_id, b.person_name], [null, 'Temp']);
});

test("deleting the account after deleting a pet leaves no number on its bookings; they keep the pet's name", async () => {
  const simba = (await addPet(CUST_Q, { name: 'Simba' })).rows[0].id;
  const upcoming = await book(CUST_Q, CHECKUP, '2030-01-06 09:00', { pet: simba });
  const past = (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status, notes, pet_id)
     values ($1, $2, $3, $4, $5, false, 'Simba', '+966500000088', 'male', 'app', now() - interval '2 days',
       now() - interval '2 days' + interval '30 minutes', now() - interval '2 days' + interval '30 minutes', 100, 'completed', 'خجول', $6)
     returning id`, [CLINIC, SEC_M, CHECKUP, V1, CUST_Q, simba])).rows[0].id;
  await as(db, CUST_Q, 'delete from pets where id = $1', [simba]);
  await as(db, CUST_Q, 'select delete_my_account()');
  const u = await bookingRow(upcoming);
  assert.deepEqual([u.status, u.person_name, u.person_phone, u.notes, u.booked_by], ['cancelled_by_customer', 'Simba', null, '', null]);
  const p = await bookingRow(past);
  assert.deepEqual([p.person_name, p.person_phone, p.notes, p.booked_by], ['Simba', null, '', null]);
  assert.equal((await one(`select count(*)::int n from bookings where person_phone = '+966500000088'`)).n, 0);
});

test("deleting the account removes the pets and their photos; the clinic's past booking still shows the pet's name", async () => {
  const bella = (await addPet(CUST_P, { name: 'Bella', species: 'dog', size: 'medium' })).rows[0].id;
  const tom = (await addPet(CUST_P, { name: 'Tom' })).rows[0].id;
  const photo = `${CUST_P}/${bella}.jpg`;
  const orphan = `${CUST_P}/${uid(777)}.jpg`; // a file left from a pet deleted earlier
  await db.query(`insert into storage.objects (bucket_id, name) values ('pets', $1), ('pets', $2)`, [photo, orphan]);
  await as(db, CUST_P, 'update pets set photo_path = $2 where id = $1', [bella, photo]);
  const past = (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status, notes, pet_id)
     values ($1, $2, $3, $4, $5, false, 'Bella', '+966500000066', 'male', 'app', now() - interval '3 days',
       now() - interval '3 days' + interval '30 minutes', now() - interval '3 days' + interval '30 minutes', 100, 'completed', 'تعض', $6)
     returning id`, [CLINIC, SEC_M, CHECKUP, V1, CUST_P, bella])).rows[0].id;
  const upcoming = await book(CUST_P, CHECKUP, '2030-01-06 09:00', { pet: tom });

  await as(db, CUST_P, 'select delete_my_account()');

  assert.equal((await one('select count(*)::int n from pets where owner_id = $1 or id in ($2, $3)', [CUST_P, bella, tom])).n, 0);
  const queued = (await db.query(`select bucket, path from storage_cleanup where bucket = 'pets' order by path`)).rows;
  assert.deepEqual(queued.map(q => q.path).sort(), [photo, orphan].sort());
  assert.deepEqual(await bookingRow(past), {
    pet_id: null, person_name: 'Bella', for_self: false, person_phone: null, person_gender: 'male', price: 100,
    status: 'completed', notes: '', booked_by: null,
  });
  const u = await bookingRow(upcoming);
  assert.deepEqual([u.status, u.pet_id, u.person_name, u.person_phone, u.booked_by], ['cancelled_by_customer', null, 'Tom', null, null]);
  const seen = (await as(db, VET_OWNER, 'select id, person_name, pet_id from business_bookings($1, now() - interval \'4 days\', now())',
    [CLINIC])).rows;
  assert.deepEqual(seen.find(x => x.id === past), { id: past, person_name: 'Bella', pet_id: null });
});

// ---------------------------------------------------------------- privileges
test('create_booking takes the pet; clients may execute it, a visitor may not (Plan 53)', async () => {
  const sig = 'create_booking(uuid,timestamptz,uuid,text,text,gender,text,boolean,double precision,double precision,text,uuid)';
  for (const [role, ok] of [['anon', false], ['authenticated', true], ['public', false]]) {
    assert.equal((await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).ok, ok, role);
  }
  assert.equal((await one(`select count(*)::int n from pg_proc where proname = 'create_booking'`)).n, 1);
  for (const fn of ['business_bookings(uuid,timestamptz,timestamptz,uuid,boolean)', 'my_bookings(boolean,int,int)',
    'admin_businesses(business_status)', 'pet_photo_writable(text)']) {
    assert.equal((await one(`select has_function_privilege('authenticated', $1::regprocedure, 'execute') ok`, [fn])).ok, true, fn);
    assert.equal((await one(`select has_function_privilege('public', $1::regprocedure, 'execute') ok`, [fn])).ok, false, fn);
  }
});
