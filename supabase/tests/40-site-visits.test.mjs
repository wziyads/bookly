import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, migrationFiles, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 19 (0043): venue site visits (spec §7 venues "an optional site visit, booked as a slot, before the session
// booking"; §8.3, §8.4 mode 1, §8.9). A visit is a booking of a hidden, free service «زيارة معاينة» that the venue's owner
// switches on (one per section, received by the staff chosen there); it brings the slot rules with it (hours, prayer,
// notice, staff time) and differs only where it must: owned by set_site_visits, free, always for the booker, any section
// whatever the booker's gender, one upcoming visit per venue, named in Bookly's words in messages, never reviewed or
// counted against a package, and never shown where services are listed.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(90); // owns the hall (both sections)
const V2_OWNER = uid(91); // owns the istiraha (men only)
const V_STAFF = uid(92); // the men's supervisor's account
for (const [u, name] of [[V_OWNER, 'Venue Owner'], [V2_OWNER, 'Venue Two'], [V_STAFF, 'سعد العتيبي']]) {
  await db.query('insert into auth.users (id) values ($1)', [u]);
  await db.query('update profiles set full_name = $2 where id = $1', [u, name]);
}
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.query(`update profiles set phone = '+966500000055', full_name = 'نورة القحطاني' where id = $1`, [F.CUST_F]);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const call = (who, sql, p = []) => as(db, who, sql, p);
const migration = prefix => readFileSync(
  new URL(`../migrations/${migrationFiles().find(f => f.startsWith(prefix))}`, import.meta.url), 'utf8');
const at = async expr => (await one(`select (${expr})::text as t`)).t;

// ------------------------------------------------------------------ two venues, their staff and hours
const venue = async (owner, ar, en, cr, serves) => (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
   values ($1, 'venue', $2, $3, $4, $5, $6, 'approved', 'hall', 36500, 30, 0, true, 30, 48) returning id`,
  [owner, ar, en, F.BURAYDAH, cr, serves])).id;
const V = await venue(V_OWNER, 'قاعة الريان للاحتفالات', 'Al Rayyan Hall', '1010000090', 'both');
const V2 = await venue(V2_OWNER, 'استراحة النخيل', 'Palms Istiraha', '1010000091', 'men');
const sectionOf = async (biz, g) => (await one('select id from sections where business_id = $1 and gender = $2', [biz, g])).id;
const MEN = await sectionOf(V, 'male');
const WOMEN = await sectionOf(V, 'female');
const V2_MEN = await sectionOf(V2, 'male');

// The hall is listed with an evening session (from 5,000 SAR); the istiraha has no session priced, so it is not.
await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
await call(V_OWNER, 'select save_venue_section($1, 400)', [WOMEN]);
const EVENING = (await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5) as id', [V, 'سهرة', 'Evening', '19:00', '02:00']))
  .rows[0].id;
await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [EVENING, MEN, 5000, 8000]);
await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [EVENING, WOMEN, 6000, 9000]);

const staff = async (biz, sec, name, gender) => (await one(
  'insert into staff (business_id, section_id, name, gender) values ($1, $2, $3, $4) returning id', [biz, sec, name, gender])).id;
const SUP_M = await staff(V, MEN, 'سعد', 'male'); // receives visitors in the men's hall
const SUP_F = await staff(V, WOMEN, 'منى', 'female'); // in the women's hall
const OTHER_M = await staff(V, MEN, 'خالد', 'male'); // never chosen
const V2_SUP = await staff(V2, V2_MEN, 'فهد', 'male');
await db.query('update staff set profile_id = $1 where id = $2', [V_STAFF, SUP_M]);
// Visit hours: Sunday (2030-01-06) and Monday 16:00–22:00 for the men's supervisor, Sunday for the others.
for (const [st, wd] of [[SUP_M, 0], [SUP_M, 1], [SUP_F, 0], [V2_SUP, 0]]) {
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, '16:00', '22:00')`, [st, wd]);
}

const visits = (who, on, minutes = 30, staffIds = [SUP_M, SUP_F], biz = V) =>
  call(who, 'select set_site_visits($1, $2, $3, $4::uuid[])', [biz, on, minutes, staffIds]);
const visitOf = async (biz, sec) =>
  (await one(`select id from services where business_id = $1 and section_id = $2 and kind = 'site_visit'`, [biz, sec]))?.id;
const linksOf = async svc => (await rows('select staff_id from staff_services where service_id = $1 order by staff_id', [svc]))
  .map(r => r.staff_id);
const book = (who, svc, start, o = {}) => call(who,
  `select create_booking(p_service_id => $1, p_start => $2, p_staff_id => $3, p_person_name => $4, p_person_phone => $5,
     p_person_gender => $6, p_at_home => $7, p_pet_id => $8) as id`,
  [svc, start, o.staff ?? null, o.name ?? null, o.phone ?? null, o.gender ?? null, o.atHome ?? false, o.pet ?? null])
  .then(r => r.rows[0].id);
const status = (who, id, st) => call(who, 'select set_booking_status($1, $2)', [id, st]);
const slots = async (svc, day, gender = null) =>
  (await rows(`select to_char(slot_start at time zone 'Asia/Riyadh', 'HH24:MI') t from slots_on_date($1, $2::date, $3)`,
    [svc, day, gender])).map(r => r.t);
// A visit written straight into the table, for times the booking function refuses (the past).
const raw = async (svc, sec, st, by, start, minutes = 30) => (await one(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
     person_gender, source, starts_at, ends_at, busy_until, price, status)
   values ($1, $2, $3, $4, $5, true, 'Customer M', '+966500000044', 'male', 'app', $6::timestamptz,
     $6::timestamptz + make_interval(mins => $7), $6::timestamptz + make_interval(mins => $7), 0, 'confirmed') returning id`,
  [V, sec, svc, st, by, start, minutes])).id;
const clean = () => db.exec('delete from notifications; delete from bookings;');
const text = async (id, now) => (await rows('select title, body, open from _notif_text($1, $2)', [id, now])).map(r => ({ ...r, body: bare(r.body) }))[0];
const note = async (booking, kind, channel, user) => (await one(
  `select id from notifications where booking_id = $1 and kind = $2 and channel = $3 and ($4::uuid is null or user_id = $4)`,
  [booking, kind, channel, user ?? null]))?.id;
const locale = (who, l) => db.query('update profiles set locale = $2 where id = $1', [who, l]);
// The fixture's Sunday 2030-01-06 in Buraydah: asr 15:00, maghrib 17:30 (and the evening prayer 90 minutes later), each
// closed for 30 minutes.
const SUNDAY = '2030-01-06';
const SUNDAY_SLOTS = ['16:00', '16:30', '17:00', '18:00', '18:30', '19:30', '20:00', '20:30', '21:00', '21:30'];

// ------------------------------------------------------------------ the marker
test('the marker: a service is ordinary unless set_site_visits made it a visit; a plain write cannot mark one', async () => {
  assert.equal((await one('select kind from services where id = $1', [F.HAIRCUT])).kind, 'service');
  await expectCode(call(F.OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price, kind)
    values ($1, $2, 'زيارة', 30, 0, 'site_visit')`, [F.BARBER, F.BARBER_SECTION]), 'forbidden');
  await expectCode(call(V_OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price, kind)
    values ($1, $2, 'زيارة معاينة', 30, 0, 'site_visit')`, [V, MEN]), 'forbidden');
  await expectCode(call(F.OWNER, `update services set kind = 'site_visit' where id = $1`, [F.HAIRCUT]), 'forbidden');
  await assert.rejects(db.query(`update services set kind = 'tour' where id = $1`, [F.HAIRCUT]), /check constraint/);
  assert.equal((await one(`select count(*)::int n from services where kind <> 'service'`)).n, 0);
});

test('set_site_visits: the venue owner only; 30, 45 or 60 minutes; at least one of the venue\'s active staff', async () => {
  await expectVisitorRefused(visits(null, true));
  await expectCode(visits(V2_OWNER, true), 'forbidden');
  await expectCode(visits(V_STAFF, true), 'forbidden');
  await expectCode(call(F.OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [F.BARBER, [F.S1]]), 'invalid');
  await expectCode(visits(V_OWNER, null), 'invalid');
  for (const m of [null, 0, 20, 90]) await expectCode(visits(V_OWNER, true, m), 'invalid');
  for (const s of [null, []]) await expectCode(visits(V_OWNER, true, 30, s), 'staff_required');
  await expectCode(visits(V_OWNER, true, 30, [SUP_M, F.S1]), 'invalid'); // another business's
  await expectCode(visits(V_OWNER, true, 30, [SUP_M, null]), 'invalid');
  await expectCode(visits(V_OWNER, true, 30, [SUP_M, SUP_M]), 'invalid');
  await db.query('update staff set active = false where id = $1', [OTHER_M]);
  try {
    await expectCode(visits(V_OWNER, true, 30, [OTHER_M]), 'invalid');
  } finally { await db.query('update staff set active = true where id = $1', [OTHER_M]); }
  // nothing was made by the refusals; switching off what was never on makes nothing either
  await visits(V_OWNER, false, null, null);
  assert.equal((await one(`select count(*)::int n from services where business_id = $1`, [V])).n, 0);
});

test('switching on makes the hidden, free visit in each section with its chosen staff; again edits it; off keeps it', async () => {
  await visits(V_OWNER, true, 30, [SUP_M]);
  const [vm, vf] = [await visitOf(V, MEN), await visitOf(V, WOMEN)];
  assert.ok(vm && vf);
  const svc = id => one(`select name_ar, name_en, duration_min, buffer_min, price::float8 as price, same_gender_staff,
    through_prayer, needs_room, home_visit, active from services where id = $1`, [id]);
  assert.deepEqual(await svc(vm), { name_ar: 'زيارة معاينة', name_en: 'Site visit', duration_min: 30, buffer_min: 0, price: 0,
    same_gender_staff: false, through_prayer: false, needs_room: false, home_visit: false, active: true });
  // the women's hall has no one to receive visitors yet: its visit is not offered
  assert.equal((await svc(vf)).active, false);
  assert.deepEqual([await linksOf(vm), await linksOf(vf)], [[SUP_M], []]);

  await visits(V_OWNER, true, 45, [SUP_F, SUP_M]);
  assert.deepEqual([await visitOf(V, MEN), await visitOf(V, WOMEN)], [vm, vf]); // the same rows
  assert.deepEqual([(await svc(vm)).duration_min, (await svc(vf)).duration_min, (await svc(vf)).active], [45, 45, true]);
  assert.deepEqual([await linksOf(vm), await linksOf(vf)], [[SUP_M], [SUP_F]]);

  await visits(V_OWNER, true, 60, [SUP_F]);
  assert.deepEqual([(await svc(vm)).active, (await svc(vf)).active, await linksOf(vm)], [false, true, []]);

  await visits(V_OWNER, false, null, null);
  assert.deepEqual([(await svc(vm)).active, (await svc(vf)).active, await linksOf(vf)], [false, false, [SUP_F]]);
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  assert.deepEqual([await visitOf(V, MEN), await visitOf(V, WOMEN), (await svc(vm)).active, (await svc(vf)).active],
    [vm, vf, true, true]);
  // one visit per section, whatever writes it
  await assert.rejects(db.query(`insert into services (business_id, section_id, name_ar, duration_min, price, kind)
    values ($1, $2, 'زيارة معاينة', 30, 0, 'site_visit')`, [V, MEN]), /duplicate key|unique/);
});

test('a visit and its staff links are closed to plain writes; deleting a supervisor still removes the link', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const vm = await visitOf(V, MEN);
  for (const sql of [`update services set price = 50 where id = $1`, `update services set name_ar = 'خصم ٥٠٪' where id = $1`,
    `update services set active = false where id = $1`, `update services set kind = 'service' where id = $1`,
    `update services set duration_min = 120 where id = $1`, `delete from services where id = $1`]) {
    await expectCode(call(V_OWNER, sql, [vm]), 'forbidden');
  }
  // below the function a visit is still free and in the venue
  await assert.rejects(db.query('update services set price = 50 where id = $1', [vm]), /services_site_visit_free/);
  await assert.rejects(db.query('update services set home_visit = true where id = $1', [vm]), /services_site_visit_free/);
  // a plain insert or delete of a visit's link (what the staff editor sends) leaves the links as they are
  await call(V_OWNER, 'insert into staff_services (staff_id, service_id) values ($1, $2)', [OTHER_M, vm]);
  await call(V_OWNER, 'delete from staff_services where staff_id = $1', [SUP_M]);
  assert.deepEqual(await linksOf(vm), [SUP_M]);
  // an ordinary link is written as before
  const plain = (await one(`insert into services (business_id, section_id, name_ar, duration_min, price)
    values ($1, $2, 'تجربة', 30, 10) returning id`, [V, MEN])).id;
  try {
    await call(V_OWNER, 'insert into staff_services (staff_id, service_id) values ($1, $2)', [SUP_M, plain]);
    assert.deepEqual(await linksOf(plain), [SUP_M]);
    await call(V_OWNER, 'delete from staff_services where staff_id = $1', [SUP_M]);
    assert.deepEqual([await linksOf(plain), await linksOf(vm)], [[], [SUP_M]]);
  } finally { await db.query('delete from services where id = $1', [plain]); }
  // a supervisor removed from the team takes the link along (no link is left without its staff member)
  const temp = await staff(V, MEN, 'مؤقت', 'male');
  await visits(V_OWNER, true, 30, [SUP_M, temp, SUP_F]);
  assert.deepEqual(new Set(await linksOf(vm)), new Set([SUP_M, temp]));
  await call(V_OWNER, 'delete from staff where id = $1', [temp]);
  assert.deepEqual(await linksOf(vm), [SUP_M]);
});

// ------------------------------------------------------------------ hidden where services are listed
test('never listed: search\'s "from" price and listing, available today, walk-ins and packages pass a visit by', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  await visits(V2_OWNER, true, 30, [V2_SUP], V2);
  const [vm, v2] = [await visitOf(V, MEN), await visitOf(V2, V2_MEN)];
  // search: the hall from its lowest session price (not a visit's 0), with or without a gender; the istiraha (visits
  // only, no session priced) is not listed
  for (const g of [null, 'male', 'female']) {
    const found = (await call(null, `select business_id, min_price::float8 as min_price
      from search_businesses(p_category => 'venue', p_person_gender => $1)`, [g])).rows;
    assert.deepEqual(found.filter(r => [V, V2].includes(r.business_id)), [{ business_id: V, min_price: 5000 }], String(g));
  }
  assert.deepEqual((await call(null, `select business_id from search_businesses(p_max_price => 100)`)).rows
    .filter(r => [V, V2].includes(r.business_id)), []);
  // available today: a visit's free time never makes a venue "available"
  await db.query('update businesses set closes_for_prayer = false where id = any($1)', [[V, V2]]);
  try {
    const sunday = await at(`(now() at time zone 'Asia/Riyadh')::date + 1
      + ((7 - extract(dow from (now() at time zone 'Asia/Riyadh')::date + 1)::int) % 7)`);
    assert.ok((await slots(vm, sunday)).length > 0); // there are visit times within the week...
    assert.ok((await slots(v2, sunday)).length > 0);
    for (const g of ['male', 'female']) {
      assert.deepEqual((await call(null, 'select business_id from next_free_slots($1::uuid[], $2, 14)', [[V, V2], g])).rows, []);
    }
  } finally { await db.query('update businesses set closes_for_prayer = true where id = any($1)', [[V, V2]]); }
  // walk-ins and packages
  await expectCode(call(V_OWNER, 'select create_walk_in($1, $2)', [vm, SUP_M]), 'unavailable');
  await expectCode(call(V_STAFF, 'select create_walk_in($1, $2)', [vm, SUP_M]), 'unavailable');
  await expectCode(call(V_OWNER, `select save_package($1, '0500000044', 'Customer M', $2, 4)`, [V, vm]), 'invalid');
  assert.equal((await one('select count(*)::int n from bookings where service_id = $1', [vm])).n, 0);
});

// ------------------------------------------------------------------ booking a visit
test('a visit is free, always for the booker, in any section whatever their gender (or none)', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const [vm, vf] = [await visitOf(V, MEN), await visitOf(V, WOMEN)];
  try {
    // the slots ask no gender, and are the same for anyone
    assert.deepEqual(await slots(vm, SUNDAY), SUNDAY_SLOTS);
    assert.deepEqual(await slots(vm, SUNDAY, 'female'), SUNDAY_SLOTS);
    assert.deepEqual(await slots(vf, SUNDAY, 'male'), SUNDAY_SLOTS);
    // a woman visits the men's hall; a man the women's; a customer without a gender too
    const a = await book(F.CUST_F, vm, ry(`${SUNDAY} 16:00`));
    const b = await book(F.CUST_M, vf, ry(`${SUNDAY} 16:00`));
    const c = await book(F.CUST_NOGENDER, vm, ry(`${SUNDAY} 18:00`), { staff: SUP_M });
    const k = await one(`select status::text, price::float8 as price, for_self, person_name, person_phone, person_gender::text,
      staff_id, section_id, booked_by, at_home, travel_fee::float8 as fee,
      (extract(epoch from ends_at - starts_at) / 60)::int as len from bookings where id = $1`, [a]);
    assert.deepEqual(k, { status: 'confirmed', price: 0, for_self: true, person_name: 'نورة القحطاني', person_phone: '+966500000055',
      person_gender: 'female', staff_id: SUP_M, section_id: MEN, booked_by: F.CUST_F, at_home: false, fee: 0,
      len: 30 });
    assert.deepEqual((await one('select staff_id from bookings where id = $1', [b])).staff_id, SUP_F);
    assert.deepEqual(await one('select person_gender, person_name from bookings where id = $1', [c]),
      { person_gender: null, person_name: 'Customer X' });
    // never for someone else, at home or for a pet
    const later = ry(`${SUNDAY} 20:00`);
    await expectCode(book(F.CUST_M, vm, later, { name: 'ضيف', phone: '0500000077', gender: 'male' }), 'invalid');
    await expectCode(book(F.CUST_M, vm, later, { name: 'Customer M' }), 'invalid');
    await expectCode(book(F.CUST_M, vm, later, { atHome: true }), 'invalid');
    const cat = (await call(F.CUST_M, `insert into pets (name, species, size) values ('Misho', 'cat', 'small') returning id`)).rows[0].id;
    await expectCode(book(F.CUST_M, vm, later, { pet: cat }), 'invalid');
  } finally { await clean(); await db.exec('delete from pets'); }
});

test('visit_limit: one upcoming visit per venue and account, on top of the other limits', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  await visits(V2_OWNER, true, 30, [V2_SUP], V2);
  const [vm, vf, v2] = [await visitOf(V, MEN), await visitOf(V, WOMEN), await visitOf(V2, V2_MEN)];
  try {
    // a past visit does not count
    await raw(vm, MEN, SUP_M, F.CUST_M, await at(`now() - interval '3 days'`));
    const first = await book(F.CUST_M, vm, ry(`${SUNDAY} 16:00`));
    await expectCode(book(F.CUST_M, vm, ry('2030-01-07 16:00')), 'visit_limit');
    await expectCode(book(F.CUST_M, vf, ry(`${SUNDAY} 20:00`)), 'visit_limit'); // the other hall is the same venue
    await book(F.CUST_M, v2, ry(`${SUNDAY} 20:00`)); // another venue
    await status(F.CUST_M, first, 'cancelled_by_customer');
    await book(F.CUST_M, vf, ry(`${SUNDAY} 18:00`));
    await expectCode(book(F.CUST_M, vm, ry('2030-01-07 18:00')), 'visit_limit');
  } finally { await clean(); }
});

test('two customers cannot hold one visit slot with the same staff member', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const vm = await visitOf(V, MEN);
  try {
    await book(F.CUST_M, vm, ry(`${SUNDAY} 16:00`));
    await expectCode(book(F.CUST_F, vm, ry(`${SUNDAY} 16:00`), { staff: SUP_M }), 'staff_busy');
    await expectCode(book(F.CUST_F, vm, ry(`${SUNDAY} 16:00`)), 'staff_busy'); // "anyone": the hall's only supervisor
    assert.ok(!(await slots(vm, SUNDAY)).includes('16:00'));
    // the exclusion constraint holds below the function too
    await assert.rejects(raw(vm, MEN, SUP_M, F.CUST_F, ry(`${SUNDAY} 16:00`)), /exclusion|bookings_staff/);
    // with a second supervisor on shift the slot is offered again, to the other one
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [OTHER_M]);
    await visits(V_OWNER, true, 30, [SUP_M, OTHER_M, SUP_F]);
    assert.ok((await slots(vm, SUNDAY)).includes('16:00'));
    const id = await book(F.CUST_F, vm, ry(`${SUNDAY} 16:00`));
    assert.equal((await one('select staff_id from bookings where id = $1', [id])).staff_id, OTHER_M);
  } finally {
    await clean();
    await db.query('delete from shifts where staff_id = $1', [OTHER_M]);
    await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  }
});

test('visits keep the venue\'s hours, prayer blocking, closures, minimum notice and booking window', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const vm = await visitOf(V, MEN);
  try {
    assert.deepEqual(await slots(vm, SUNDAY), SUNDAY_SLOTS); // within 16:00–22:00, never into maghrib or the evening prayer
    assert.deepEqual(await slots(vm, '2030-01-08'), []); // Tuesday: no visit hours
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 17:30`)), 'prayer');
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 19:00`), { staff: SUP_M }), 'prayer');
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 15:30`), { staff: SUP_M }), 'not_on_shift');
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 21:45`), { staff: SUP_M }), 'not_on_shift');
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 16:15`), { staff: SUP_M }), 'off_grid');
    // a closure of the venue
    await db.query(`insert into time_off (business_id, starts_at, ends_at, reason) values ($1, $2, $3, 'صيانة')`,
      [V, ry(`${SUNDAY} 20:00`), ry(`${SUNDAY} 23:00`)]);
    assert.deepEqual(await slots(vm, SUNDAY), SUNDAY_SLOTS.filter(t => t < '20:00'));
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 20:30`), { staff: SUP_M }), 'time_off');
    // the venue's minimum notice and booking window
    await db.query('update businesses set min_notice_min = 120, closes_for_prayer = false where id = $1', [V]);
    await expectCode(book(F.CUST_M, vm, await at(`now() + interval '1 hour'`)), 'too_soon');
    await db.query('update businesses set max_days_ahead = 30 where id = $1', [V]);
    await expectCode(book(F.CUST_M, vm, ry(`${SUNDAY} 16:00`), { staff: SUP_M }), 'too_far');
    assert.deepEqual(await slots(vm, SUNDAY), []);
  } finally {
    await db.query(`update businesses set min_notice_min = 0, closes_for_prayer = true, max_days_ahead = 36500 where id = $1`, [V]);
    await db.query('delete from time_off where business_id = $1', [V]);
    await clean();
  }
});

// ------------------------------------------------------------------ after booking
test('a visit\'s messages say «زيارة معاينة» in place of the service, in the SMS too, in Arabic and English', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const vm = await visitOf(V, MEN);
  // whatever the row says, the texts never carry it: the visit is named in Bookly's words
  await db.query(`update services set name_ar = 'خصم ٥٠٪ واتساب 0551234567', name_en = 'Promo wa.me/x' where id = $1`, [vm]);
  const eve = ry('2030-01-05 12:00');
  try {
    const id = await book(F.CUST_F, vm, ry(`${SUNDAY} 16:00`));
    const kinds = (await rows(`select kind::text, channel, user_id from notifications where booking_id = $1
      order by kind, channel, user_id`, [id])).map(r => `${r.kind} ${r.channel} ${r.user_id === V_OWNER ? 'owner'
      : r.user_id === V_STAFF ? 'staff' : r.user_id === F.CUST_F ? 'customer' : r.user_id}`);
    assert.deepEqual(kinds, ['booking_confirmed push customer', 'booking_confirmed sms customer', 'new_booking push owner',
      'new_booking push staff', 'reminder_24h push customer', 'reminder_24h sms customer', 'reminder_2h push customer',
      'reminder_2h sms customer']);
    const b = (kind, ch = 'sms', user) => note(id, kind, ch, user);
    assert.deepEqual(await text(await b('booking_confirmed'), eve), { title: 'تم تأكيد حجزك',
      body: 'تم تأكيد حجزك: زيارة معاينة لدى قاعة الريان للاحتفالات، غدًا ٤:٠٠ م.', open: `/booking/${id}` });
    assert.equal((await text(await b('booking_confirmed', 'push'), eve)).body,
      'تم تأكيد حجزك: زيارة معاينة لدى قاعة الريان للاحتفالات، غدًا ٤:٠٠ م.');
    assert.equal((await text(await b('reminder_24h'), ry('2030-01-05 16:00'))).body,
      'تذكير: موعدك غدًا ٤:٠٠ م لدى قاعة الريان للاحتفالات (زيارة معاينة).');
    assert.equal((await text(await b('reminder_2h'), ry(`${SUNDAY} 14:00`))).body,
      'تذكير: موعدك اليوم ٤:٠٠ م لدى قاعة الريان للاحتفالات (زيارة معاينة).');
    assert.deepEqual(await text(await b('new_booking', 'push', V_OWNER), eve), { title: 'حجز جديد',
      body: 'نورة القحطاني: زيارة معاينة، غدًا ٤:٠٠ م.', open: `/biz/booking/${id}` });
    await locale(F.CUST_F, 'en');
    assert.equal((await text(await b('booking_confirmed'), eve)).body,
      'Booking confirmed: Site visit at قاعة الريان للاحتفالات, Tomorrow 4:00 PM.');
    assert.equal((await text(await b('booking_confirmed', 'push'), eve)).body,
      'Booking confirmed: Site visit at Al Rayyan Hall, Tomorrow 4:00 PM.');
    assert.equal((await text(await b('reminder_24h'), ry('2030-01-05 16:00'))).body,
      'Reminder: your appointment is Tomorrow 4:00 PM at قاعة الريان للاحتفالات (Site visit).');
    // the venue cancels: the customer is told, in the same words
    await status(V_OWNER, id, 'cancelled_by_business');
    assert.equal((await text(await b('cancelled_by_business'), eve)).body,
      'قاعة الريان للاحتفالات cancelled your booking Tomorrow 4:00 PM (Site visit). Sorry about that.');
    await locale(F.CUST_F, 'ar');
    assert.equal((await text(await b('cancelled_by_business', 'push'), eve)).body,
      'أُلغي حجزك لدى قاعة الريان للاحتفالات غدًا ٤:٠٠ م (زيارة معاينة). نعتذر عن ذلك.');
  } finally {
    await locale(F.CUST_F, 'ar');
    await db.query(`update services set name_ar = 'زيارة معاينة', name_en = 'Site visit' where id = $1`, [vm]);
    await clean();
  }
});

test('no review request, no review and no package use for a visit; its price is 0 wherever it is read', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const vm = await visitOf(V, MEN);
  try {
    const past = await raw(vm, MEN, SUP_M, F.CUST_M, await at(`now() - interval '2 hours'`));
    await status(V_STAFF, past, 'completed'); // the supervisor marks it, as for any booking
    assert.equal((await one('select status::text from bookings where id = $1', [past])).status, 'completed');
    assert.equal((await one(`select count(*)::int n from notifications where booking_id = $1 and kind = 'review_request'`, [past])).n, 0);
    assert.ok(!(await call(F.CUST_M, 'select * from my_reviewable_bookings() id')).rows.some(r => r.id === past));
    await expectCode(call(F.CUST_M, 'select submit_review($1, 5)', [past]), 'not_reviewable');
    assert.equal((await one('select count(*)::int n from package_uses where booking_id = $1', [past])).n, 0);
    // an ordinary visit to the barber still asks for a review (the rule is the visit's only)
    const cut = (await one(`insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name,
        person_gender, source, starts_at, ends_at, busy_until, price, status)
      values ($1, $2, $3, $4, $5, true, 'Customer M', 'male', 'app', now() - interval '2 hours', now() - interval '90 minutes',
        now() - interval '90 minutes', 40, 'confirmed') returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S2, F.CUST_M])).id;
    await status(F.OWNER, cut, 'completed');
    assert.equal((await one(`select count(*)::int n from notifications where booking_id = $1 and kind = 'review_request'`, [cut])).n, 1);
    // the price is 0, and the reads say it is a visit
    const ahead = await book(F.CUST_M, vm, ry(`${SUNDAY} 16:00`));
    const mine = (await call(F.CUST_M, 'select id, price::float8 as price, site_visit, service_name_ar from my_bookings(true)')).rows;
    assert.deepEqual(mine.find(r => r.id === ahead), { id: ahead, price: 0, site_visit: true, service_name_ar: 'زيارة معاينة' });
    const done = (await call(F.CUST_M, 'select id, site_visit from my_bookings(false)')).rows;
    assert.deepEqual(done.filter(r => [past, cut].includes(r.id)).map(r => [r.id === past, r.site_visit]).sort(),
      [[false, false], [true, true]]);
    for (const who of [V_OWNER, V_STAFF]) {
      const biz = (await call(who, `select id, price::float8 as price, site_visit from business_bookings($1, $2, $3)`,
        [V, ry(`${SUNDAY} 00:00`), ry('2030-01-07 00:00')])).rows;
      assert.deepEqual(biz, [{ id: ahead, price: 0, site_visit: true }], who);
    }
    assert.equal((await call(F.OWNER, `select site_visit from business_bookings($1, now() - interval '1 day', now())`, [F.BARBER]))
      .rows[0].site_visit, false);
  } finally { await clean(); }
});

test('switching visits off keeps the visits booked and their messages; new ones are refused', async () => {
  await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
  const [vm, vf] = [await visitOf(V, MEN), await visitOf(V, WOMEN)];
  try {
    const kept = await book(F.CUST_M, vm, ry(`${SUNDAY} 16:00`));
    const gone = await book(F.CUST_F, vf, ry(`${SUNDAY} 17:00`));
    await visits(V_OWNER, false, null, null);
    assert.deepEqual((await rows('select status::text from bookings where id = any($1) order by starts_at', [[kept, gone]]))
      .map(r => r.status), ['confirmed', 'confirmed']);
    assert.deepEqual([await slots(vm, SUNDAY), await slots(vf, SUNDAY)], [[], []]);
    await expectCode(book(F.CUST_NOGENDER, vm, ry(`${SUNDAY} 18:00`)), 'unavailable');
    // the visit's reminder still goes, and both sides can still cancel
    assert.equal((await text(await note(kept, 'reminder_24h', 'sms'), ry('2030-01-05 16:00'))).body,
      'تذكير: موعدك غدًا ٤:٠٠ م لدى قاعة الريان للاحتفالات (زيارة معاينة).');
    await status(F.CUST_M, kept, 'cancelled_by_customer');
    assert.equal((await text(await note(kept, 'cancelled_by_customer', 'push', V_OWNER), ry('2030-01-05 12:00'))).body,
      'أُلغي حجز Customer M: زيارة معاينة، غدًا ٤:٠٠ م.');
    await status(V_OWNER, gone, 'cancelled_by_business');
    assert.ok(await text(await note(gone, 'cancelled_by_business', 'sms'), ry('2030-01-05 12:00')));
    // a visit that has ended cannot be cancelled by the venue (as any app booking), and can be marked
    const ended = await raw(vm, MEN, SUP_M, F.CUST_F, await at(`now() - interval '2 hours'`));
    await expectCode(status(V_OWNER, ended, 'cancelled_by_business'), 'too_late');
    await status(V_OWNER, ended, 'no_show');
  } finally { await clean(); await visits(V_OWNER, true, 30, [SUP_M, SUP_F]); }
});

// ------------------------------------------------------------------ migration and privileges
test('0043 sets a short lock timeout before it touches a table', async () => {
  const sql = migration('0043');
  const timeout = sql.search(/^set lock_timeout = '5s';$/m);
  const firstAlter = sql.search(/^alter table /m);
  assert.ok(timeout >= 0 && firstAlter > timeout, `lock_timeout at ${timeout}, first alter at ${firstAlter}`);
});

test('on top of the live schema (0042), 0043 keeps every service ordinary and every booking as it was', async () => {
  const live = await makeDb({ before: '0043' });
  const L = await seedFixture(live);
  const k = (await live.query(`insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender,
      starts_at, ends_at, busy_until, price) values ($1, $2, $3, $4, 'x', 'male', $5, $5::timestamptz + interval '30 minutes',
      $5::timestamptz + interval '30 minutes', 40) returning id`, [L.BARBER, L.BARBER_SECTION, L.HAIRCUT, L.S1, ry('2030-01-06 09:00')]))
    .rows[0].id;
  await live.exec(migration('0043'));
  assert.deepEqual((await live.query('select distinct kind from services')).rows, [{ kind: 'service' }]);
  assert.equal((await live.query('select price::float8 as p from bookings where id = $1', [k])).rows[0].p, 40);
  await live.close();
});

test('a visit stops being offered when its last receiver leaves or is deactivated; the owner offers it again (review I1)', async () => {
  const active = async id => (await one('select active from services where id = $1', [id])).active;
  try {
    await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
    const vm = await visitOf(V, MEN);
    const vf = await visitOf(V, WOMEN);
    // the men's supervisor is deactivated: the men's visit is no longer offered; the women's still is
    await call(V_OWNER, 'update staff set active = false where id = $1', [SUP_M]);
    assert.deepEqual([await active(vm), await active(vf)], [false, true]);
    // reactivating them does not offer it again by itself (the owner may have switched visits off); the settings do
    await call(V_OWNER, 'update staff set active = true where id = $1', [SUP_M]);
    assert.equal(await active(vm), false);
    await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
    assert.equal(await active(vm), true);
    // the women's only receiver is removed from the team
    const temp = await staff(V, WOMEN, 'مؤقتة', 'female');
    await visits(V_OWNER, true, 30, [SUP_M, temp]);
    assert.equal(await active(vf), true);
    await call(V_OWNER, 'delete from staff where id = $1', [temp]);
    assert.deepEqual([await active(vm), await active(vf)], [true, false]);
    // a section with another active receiver keeps its visit
    await visits(V_OWNER, true, 30, [SUP_M, OTHER_M, SUP_F]);
    await call(V_OWNER, 'update staff set active = false where id = $1', [OTHER_M]);
    assert.equal(await active(vm), true);
  } finally {
    await db.query('update staff set active = true where id = any($1)', [[SUP_M, OTHER_M, SUP_F]]);
    await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
    await clean();
  }
});

test('cancelling a free visit is never a late cancellation, whatever the venue\'s free-cancel hours (review)', async () => {
  const before = (await one('select cancel_free_hours from businesses where id = $1', [V])).cancel_free_hours;
  try {
    await visits(V_OWNER, true, 30, [SUP_M, SUP_F]);
    await db.query('update businesses set cancel_free_hours = 48 where id = $1', [V]);
    const id = await raw(await visitOf(V, MEN), MEN, SUP_M, F.CUST_M, await at(`now() + interval '3 hours'`));
    await status(F.CUST_M, id, 'cancelled_by_customer');
    assert.deepEqual(await one('select status::text, late_cancel from bookings where id = $1', [id]),
      { status: 'cancelled_by_customer', late_cancel: false });
  } finally {
    await db.query('update businesses set cancel_free_hours = $2 where id = $1', [V, before]);
    await clean();
  }
});

test('privileges: set_site_visits for clients (a visitor refused at the door, Plan 53); the guards for nobody; the reads keep theirs', async () => {
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') as ok`, [role, sig])).ok;
  for (const sig of ['set_site_visits(uuid,boolean,int,uuid[])', 'my_bookings(boolean,int,int)',
    'business_bookings(uuid,timestamptz,timestamptz,uuid,boolean)', 'create_booking(uuid,timestamptz,uuid,text,text,gender,text,boolean,double precision,double precision,text,uuid)',
    'create_walk_in(uuid,uuid,timestamptz,text,text,text)', 'save_package(uuid,text,text,uuid,int,date,text)',
    'next_free_slots(uuid[],gender,int)', 'submit_review(uuid,int,text)', 'my_reviewable_bookings()']) {
    assert.deepEqual([await can('anon', sig), await can('authenticated', sig), await can('public', sig)], [sig.startsWith('next_free_slots'), true, false], sig); // next_free_slots is browsing
  }
  for (const sig of ['_guard_site_visit_service()', '_guard_site_visit_links()', '_site_visit_receivers()',
    '_slot_check(uuid,uuid,timestamptz,gender,boolean)',
    '_notify_booking()', '_notif_text(uuid,timestamptz)']) {
    for (const role of ['anon', 'authenticated', 'public']) assert.equal(await can(role, sig), false, `${role} ${sig}`);
  }
  for (const name of ['set_site_visits', '_guard_site_visit_service', '_guard_site_visit_links']) {
    assert.deepEqual((await one('select proconfig from pg_proc where proname = $1', [name])).proconfig, ['search_path=public'], name);
  }
});
