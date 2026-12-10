import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 17 (0041): venues (spec §1, §3 anti-goal 3, §7 venues, §8.4 mode 4, §8.5). Halls, istirahas and chalets with
// sections of a set capacity, named sessions with real start and end times priced per date (weekday, weekend, dated
// overrides or closed), add-ons and versioned terms; a session is booked for one date, one or more sections, a guest
// count, add-ons and the current terms, and no section can hold two bookings for overlapping times.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(60); // owns the hall
const V2_OWNER = uid(61); // owns the istiraha
const V_STAFF = uid(62); // works at the hall
const CUST_V = uid(63); // deletes the account
for (const [u, name, phone] of [[V_OWNER, 'Venue Owner', null], [V2_OWNER, 'Venue Two', null],
  [V_STAFF, 'سعد العتيبي', null], [CUST_V, 'Customer V', '+966500000066']]) {
  await db.query('insert into auth.users (id, phone) values ($1, $2)', [u, phone]);
  await db.query('update profiles set full_name = $2 where id = $1', [u, name]);
}
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.query(`update profiles set phone = '+966500000055', full_name = 'نورة القحطاني' where id = $1`, [F.CUST_F]);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const call = (who, sql, params = []) => as(db, who, sql, params);
const blocked = p => assert.rejects(p, e => /permission denied|row-level security/.test(e.message));
const dayPlus = async n => (await one(`select ((now() at time zone 'Asia/Riyadh')::date + $1::int)::text d`, [n])).d;

// ------------------------------------------------------------------ two venues
const venue = async (owner, ar, en, cr, serves) => (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     amenities, max_days_ahead, cancel_free_hours)
   values ($1, 'venue', $2, $3, $4, $5, $6, 'approved', 'hall', '{parking,stage}', 36500, 48) returning id`,
  [owner, ar, en, F.BURAYDAH, cr, serves])).id;
const V = await venue(V_OWNER, 'قاعة الريان للاحتفالات', 'Al Rayyan Hall', '1010000060', 'both');
const V2 = await venue(V2_OWNER, 'استراحة النخيل', 'Palms Istiraha', '1010000061', 'men');
const sectionOf = async (biz, g) => (await one('select id from sections where business_id = $1 and gender = $2', [biz, g])).id;
const MEN = await sectionOf(V, 'male');
const WOMEN = await sectionOf(V, 'female');
const V2_MEN = await sectionOf(V2, 'male');

await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
await call(V_OWNER, 'select save_venue_section($1, 400)', [WOMEN]);
await call(V2_OWNER, 'select save_venue_section($1, 100)', [V2_MEN]);

const session = async (biz, ar, en, a, b, who = V_OWNER) =>
  (await call(who, 'select save_venue_session($1, $2, $3, $4, $5) as id', [biz, ar, en, a, b])).rows[0].id;
const EVENING = await session(V, 'سهرة', 'Evening', '19:00', '02:00'); // ends the next day
const FULL_DAY = await session(V, 'يوم كامل', 'Full day', '08:00', '08:00'); // 24 hours
const EARLY = await session(V, 'صباحي مبكر', 'Early', '01:00', '07:00');
const V2_EVENING = await session(V2, 'سهرة', 'Evening', '20:00', '01:00', V2_OWNER);

const price = (s, sec, wd, we, who = V_OWNER) => call(who, 'select save_venue_prices($1, $2, $3, $4)', [s, sec, wd, we]);
for (const [s, sec, wd, we] of [[EVENING, MEN, 5000, 8000], [EVENING, WOMEN, 6000, 9000], [FULL_DAY, MEN, 9000, 12000],
  [FULL_DAY, WOMEN, 10000, 14000], [EARLY, MEN, 2000, 2500], [EARLY, WOMEN, 2000, 2500]]) {
  await price(s, sec, wd, we);
}
await price(V2_EVENING, V2_MEN, 3000, 4000, V2_OWNER);

const addon = async (biz, ar, en, p, perGuest, who = V_OWNER) =>
  (await call(who, 'select save_venue_addon($1, $2, $3, $4, $5) as id', [biz, ar, en, p, perGuest])).rows[0].id;
const SOUND = await addon(V, 'نظام صوت', 'Sound system', 1500, false);
const CATERING = await addon(V, 'ضيافة', 'Catering', 25, true);

const TERMS_TEXT = 'يُدفع المبلغ في القاعة. الإلغاء مجاني حتى ٤٨ ساعة قبل الموعد.';
const terms = async (biz, body, who = V_OWNER) => (await call(who, 'select publish_venue_terms($1, $2) as id', [biz, body])).rows[0].id;
const TERMS1 = await terms(V, TERMS_TEXT); // the istiraha publishes none

const override = (o, who = V_OWNER) => call(who, 'select save_venue_override($1, $2::date, $3::date, $4, $5, $6, $7, $8, $9) as id',
  [o.biz ?? V, o.from, o.to === undefined ? o.from : o.to, o.session ?? null, o.section ?? null, o.closed ?? false,
   o.price ?? null, o.label ?? '', o.id ?? null]).then(r => r.rows[0].id);
// Eid (Monday to Wednesday, 14 to 16 January 2030): the evening at 15,000 for every section and 18,000 for the women's
// section; the full day closed on the 15th.
await override({ from: '2030-01-14', to: '2030-01-16', session: EVENING, price: 15000, label: 'عيد الأضحى' });
await override({ from: '2030-01-14', to: '2030-01-16', session: EVENING, section: WOMEN, price: 18000, label: 'عيد الأضحى' });
await override({ from: '2030-01-15', session: FULL_DAY, closed: true, label: 'عيد الأضحى' });
// 20 and 21 January: everything closed; the evening's own price on the 20th does not reopen it (a closure wins).
await override({ from: '2030-01-20', to: '2030-01-21', closed: true, label: 'صيانة' });
await override({ from: '2030-01-20', session: EVENING, price: 20000 });

// 2030-01-06 is a Sunday: the 8th a Tuesday, the 10th a Thursday, the 12th a Saturday, the 13th a Sunday.
const book = (who, o = {}) => call(who,
  'select create_venue_booking($1, $2::date, $3, $4::uuid[], $5, $6::jsonb, $7, $8, $9) as id',
  [o.venue ?? V, o.date === undefined ? '2030-01-08' : o.date, o.session === undefined ? EVENING : o.session,
   o.sections === undefined ? [MEN] : o.sections, o.guests === undefined ? 100 : o.guests,
   o.addons === undefined ? '[]' : (o.addons === null ? null : JSON.stringify(o.addons)),
   'terms' in o ? o.terms : TERMS1, o.notes ?? '', o.expected ?? null]).then(r => r.rows[0].id);
const bookV2 = (who, o = {}) => book(who, { venue: V2, session: V2_EVENING, sections: [V2_MEN], terms: null, ...o });
const clean = () => db.exec('delete from notifications; delete from venue_bookings;');
const avail = async (who, biz, date) => (await call(who, 'select * from venue_availability($1, $2::date)', [biz, date])).rows;
const cell = (list, s, sec) => list.find(r => r.session_id === s && r.section_id === sec);
const status = (who, id, st) => call(who, 'select set_venue_booking_status($1, $2)', [id, st]);
const vb = async id => one(
  `select status::text, person_name, person_phone, notes, booked_by, guests, total::float8 as total, late_cancel,
          cancelled_at, terms_id, terms_accepted_at, event_date::text as event_date, starts_at, ends_at, price_lines
     from venue_bookings where id = $1`, [id]);

// A booking written straight into the tables, for times the booking function refuses (the past, the next hours).
const raw = async ({ by = F.CUST_F, start, end, sections = [MEN], st = 'confirmed', session = EVENING, venue = V,
  name = 'نورة القحطاني', phone = '+966500000055' }) => {
  const id = (await one(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name,
       person_phone, guests, total, session_name_ar, session_name_en)
     select $1, $2, $3, ($4::timestamptz at time zone 'Asia/Riyadh')::date, $4, $5, $6, $7, $8, 10, 0, s.name_ar, s.name_en
       from venue_sessions s where s.id = $2 returning id`,
    [venue, session, by, start, end, st, name, phone])).id;
  for (const s of sections) {
    await db.query(
      `insert into venue_booking_sections (booking_id, section_id, business_id, status, starts_at, ends_at, price)
       values ($1, $2, $3, $4, $5, $6, 0)`, [id, s, venue, st, start, end]);
  }
  return id;
};
const at = async expr => (await one(`select (${expr})::text as t`)).t;

// ------------------------------------------------------------------ the venue's profile
test('venues: the category, and a venue type and amenities on venues only', async () => {
  assert.deepEqual(await one(`select name_ar, name_en, sort_order from categories where slug = 'venue'`),
    { name_ar: 'قاعات واستراحات', name_en: 'Halls & istirahas', sort_order: 5 });
  await expectCode(call(F.OWNER, `update businesses set venue_type = 'hall' where id = $1`, [F.BARBER]), 'invalid');
  await expectCode(call(F.OWNER, `update businesses set amenities = '{parking}' where id = $1`, [F.BARBER]), 'invalid');
  await expectCode(call(V_OWNER, `update businesses set venue_type = 'tent' where id = $1`, [V]), 'invalid');
  await expectCode(call(V_OWNER, `update businesses set amenities = '{parking,helipad}' where id = $1`, [V]), 'invalid');
  await call(V_OWNER, `update businesses set venue_type = 'chalet', amenities = '{wifi,pool,wifi,parking}' where id = $1`, [V]);
  assert.deepEqual(await one('select venue_type, amenities from businesses where id = $1', [V]),
    { venue_type: 'chalet', amenities: ['parking', 'pool', 'wifi'] });
  await call(V_OWNER, `update businesses set venue_type = 'hall', amenities = '{parking,stage}' where id = $1`, [V]);
  // A new venue takes bookings up to a year ahead unless it says otherwise; its type may come later.
  const nv = (await call(V_OWNER,
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves)
     values ($1, 'venue', 'شاليه جديد', $2, '1010000069', 'women') returning id, max_days_ahead, venue_type, amenities`,
    [V_OWNER, F.BURAYDAH])).rows[0];
  assert.deepEqual([nv.max_days_ahead, nv.venue_type, nv.amenities], [365, null, []]);
  await db.query('delete from businesses where id = $1', [nv.id]);
});

test('capacity: venue sections only, 1 to 5000 guests, saved by the owner', async () => {
  await expectVisitorRefused(call(null, 'select save_venue_section($1, 10)', [MEN]));
  await expectCode(call(V_OWNER, 'select save_venue_section($1, 10)', [uid(999)]), 'not_found');
  await expectCode(call(V2_OWNER, 'select save_venue_section($1, 10)', [MEN]), 'forbidden');
  await expectCode(call(F.OWNER, 'select save_venue_section($1, 10)', [F.BARBER_SECTION]), 'invalid');
  for (const bad of [0, 5001, null]) await expectCode(call(V_OWNER, 'select save_venue_section($1, $2)', [MEN, bad]), 'invalid');
  await blocked(call(V_OWNER, 'update sections set capacity = 10 where id = $1', [MEN]));
  // the rule holds below the function too
  await expectCode(db.query('update sections set capacity = 10 where id = $1', [F.BARBER_SECTION]), 'invalid');
  await call(V_OWNER, 'select save_venue_section($1, 5000)', [MEN]);
  await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
  assert.equal((await one('select capacity from sections where id = $1', [MEN])).capacity, 300);
});

test('sessions: named by the owner, whole minutes, ending the next day when the end is not after the start; at most ten', async () => {
  const save = (who, biz, ar, en, a, b, active = true, id = null) =>
    call(who, 'select save_venue_session($1, $2, $3, $4, $5, $6, $7) as id', [biz, ar, en, a, b, active, id]);
  try {
    await expectVisitorRefused(save(null, V, 'ظهرية', '', '12:00', '18:00'));
    await expectCode(save(V2_OWNER, V, 'ظهرية', '', '12:00', '18:00'), 'forbidden');
    await expectCode(save(V_STAFF, V, 'ظهرية', '', '12:00', '18:00'), 'forbidden');
    await expectCode(save(F.OWNER, F.BARBER, 'ظهرية', '', '12:00', '18:00'), 'invalid');
    await expectCode(save(V_OWNER, V, 'ظهرية', '', '12:00', '18:00', true, V2_EVENING), 'not_found');
    await expectCode(save(V_OWNER, V, '   ', '', '12:00', '18:00'), 'name_required');
    await expectCode(save(V_OWNER, V, 'س'.repeat(41), '', '12:00', '18:00'), 'too_long');
    await expectCode(save(V_OWNER, V, 'ظهرية', 'e'.repeat(41), '12:00', '18:00'), 'too_long');
    await expectCode(save(V_OWNER, V, 'ظهرية', '', '12:00:30', '18:00'), 'invalid');
    await expectCode(save(V_OWNER, V, 'ظهرية', '', null, '18:00'), 'invalid');
    await expectCode(save(V_OWNER, V, 'ظهرية', '', '12:00', null), 'invalid');
    const id = (await save(V_OWNER, V, '  ظهرية ', '', '12:00', '18:00')).rows[0].id;
    assert.deepEqual(await one('select name_ar, name_en, start_time, end_time, active from venue_sessions where id = $1', [id]),
      { name_ar: 'ظهرية', name_en: '', start_time: '12:00:00', end_time: '18:00:00', active: true });
    assert.equal((await save(V_OWNER, V, 'ظهرية', 'Noon', '12:00', '17:00', false, id)).rows[0].id, id);
    assert.deepEqual(await one('select name_en, end_time, active from venue_sessions where id = $1', [id]),
      { name_en: 'Noon', end_time: '17:00:00', active: false });
    // ten active sessions at most (the inactive one does not count)
    for (let i = 1; i <= 7; i++) await save(V_OWNER, V, `جلسة ${i}`, '', '10:00', '11:00');
    await expectCode(save(V_OWNER, V, 'الحادية عشرة', '', '10:00', '11:00'), 'too_many');
    await expectCode(save(V_OWNER, V, 'ظهرية', 'Noon', '12:00', '17:00', true, id), 'too_many');
    await save(V_OWNER, V, 'غير نشطة', '', '10:00', '11:00', false);
  } finally {
    await db.query('delete from venue_sessions where business_id = $1 and id <> all($2)', [V, [EVENING, FULL_DAY, EARLY]]);
  }
});

test('prices: per session and section, a weekday and a weekend price of 0 to 1,000,000 SAR; removable', async () => {
  await expectVisitorRefused(price(EARLY, MEN, 1, 1, null));
  await expectCode(price(uid(999), MEN, 1, 1), 'not_found');
  await expectCode(price(EARLY, MEN, 1, 1, V2_OWNER), 'forbidden');
  await expectCode(price(EARLY, V2_MEN, 1, 1), 'invalid');
  await expectCode(price(EARLY, MEN, 1, null), 'invalid');
  await expectCode(price(EARLY, MEN, null, 1), 'invalid');
  await expectCode(price(EARLY, MEN, -1, 1), 'invalid');
  await expectCode(price(EARLY, MEN, 1, 1000000.01), 'invalid');
  await expectCode(price(EARLY, MEN, 1.005, 1), 'invalid');
  await price(EARLY, MEN, 2100, 2600.5);
  assert.deepEqual(await one(
    `select weekday_price::float8 as wd, weekend_price::float8 as we, business_id from venue_prices where session_id = $1 and section_id = $2`,
    [EARLY, MEN]), { wd: 2100, we: 2600.5, business_id: V });
  await price(EARLY, MEN, null, null); // the section is no longer offered in that session
  assert.equal((await rows('select 1 from venue_prices where session_id = $1 and section_id = $2', [EARLY, MEN])).length, 0);
  await price(EARLY, MEN, 2000, 2500);
});

test('overrides: a date range, one session or all, one section or all, a price or closed; one scope never overlaps itself', async () => {
  const o = { from: '2030-03-01', price: 1 };
  await expectVisitorRefused(override(o, null));
  await expectCode(override(o, V2_OWNER), 'forbidden');
  await expectCode(override({ ...o, biz: F.BARBER }, F.OWNER), 'invalid');
  await expectCode(override({ ...o, id: uid(999) }), 'not_found');
  await expectCode(override({ ...o, to: '2030-02-28' }), 'invalid');
  await expectCode(override({ ...o, to: '2031-03-03' }), 'invalid'); // more than a year
  await expectCode(override({ ...o, to: null }), 'invalid');
  await expectCode(override({ ...o, session: V2_EVENING }), 'invalid');
  await expectCode(override({ ...o, section: V2_MEN }), 'invalid');
  await expectCode(override({ ...o, closed: true }), 'invalid'); // closed carries no price
  await expectCode(override({ ...o, price: null }), 'invalid'); // open needs one
  await expectCode(override({ ...o, price: 1000001 }), 'invalid');
  await expectCode(override({ ...o, price: 1.001 }), 'invalid');
  await expectCode(override({ ...o, label: 'ع'.repeat(41) }), 'too_long');
  // the same scope on overlapping dates; a narrower or wider scope may overlap (the more specific one wins)
  await expectCode(override({ from: '2030-01-16', to: '2030-01-17', session: EVENING, price: 1 }), 'overlap');
  const a = await override({ from: '2030-01-16', to: '2030-01-17', session: EVENING, section: MEN, price: 16000 });
  assert.equal(await override({ id: a, from: '2030-01-17', session: EVENING, section: MEN, price: 16500, label: ' ذروة ' }), a);
  assert.deepEqual(await one(
    `select starts_on::text as s, ends_on::text as e, session_id, section_id, closed, price::float8 as price, label
       from venue_price_overrides where id = $1`, [a]),
    { s: '2030-01-17', e: '2030-01-17', session_id: EVENING, section_id: MEN, closed: false, price: 16500, label: 'ذروة' });
  await expectVisitorRefused(call(null, 'select delete_venue_override($1)', [a]));
  await expectCode(call(V2_OWNER, 'select delete_venue_override($1)', [a]), 'not_found');
  await call(V_OWNER, 'select delete_venue_override($1)', [a]);
  await expectCode(call(V_OWNER, 'select delete_venue_override($1)', [a]), 'not_found');
});

test('add-ons: named and priced by the owner, once per booking or per guest; at most thirty', async () => {
  const save = (who, biz, ar, en, p, perGuest, active = true, id = null) =>
    call(who, 'select save_venue_addon($1, $2, $3, $4, $5, $6, $7) as id', [biz, ar, en, p, perGuest, active, id]);
  try {
    await expectVisitorRefused(save(null, V, 'كوشة', '', 100, false));
    await expectCode(save(V2_OWNER, V, 'كوشة', '', 100, false), 'forbidden');
    await expectCode(save(F.OWNER, F.BARBER, 'كوشة', '', 100, false), 'invalid');
    await expectCode(save(V_OWNER, V, 'كوشة', '', 100, false, true, uid(999)), 'not_found');
    await expectCode(save(V_OWNER, V, ' ', '', 100, false), 'name_required');
    await expectCode(save(V_OWNER, V, 'ك'.repeat(61), '', 100, false), 'too_long');
    await expectCode(save(V_OWNER, V, 'كوشة', 'k'.repeat(61), 100, false), 'too_long');
    for (const bad of [-1, 100000.01, 1.005, null]) await expectCode(save(V_OWNER, V, 'كوشة', '', bad, false), 'invalid');
    await expectCode(save(V_OWNER, V, 'كوشة', '', 100, null), 'invalid');
    const id = (await save(V_OWNER, V, ' كوشة ', 'Stage decor', 3000, false)).rows[0].id;
    await save(V_OWNER, V, 'كوشة', 'Stage decor', 3500, false, false, id);
    assert.deepEqual(await one('select name_ar, name_en, price::float8 as price, per_guest, active from venue_addons where id = $1', [id]),
      { name_ar: 'كوشة', name_en: 'Stage decor', price: 3500, per_guest: false, active: false });
    // thirty active add-ons at most (the inactive one does not count)
    for (let i = 1; i <= 28; i++) await save(V_OWNER, V, `إضافة ${i}`, '', 1, false);
    await expectCode(save(V_OWNER, V, 'الحادية والثلاثون', '', 1, false), 'too_many');
  } finally {
    await db.query('delete from venue_addons where business_id = $1 and id <> all($2)', [V, [SOUND, CATERING]]);
  }
});

test('terms: published by the owner as numbered versions; the newest is current and no version ever changes', async () => {
  await expectVisitorRefused(call(null, 'select publish_venue_terms($1, $2)', [V, 'x']));
  await expectCode(call(V2_OWNER, 'select publish_venue_terms($1, $2)', [V, 'x']), 'forbidden');
  await expectCode(call(F.OWNER, 'select publish_venue_terms($1, $2)', [F.BARBER, 'x']), 'invalid');
  await expectCode(call(V_OWNER, 'select publish_venue_terms($1, $2)', [V, '  ']), 'body_required');
  await expectCode(call(V_OWNER, 'select publish_venue_terms($1, $2)', [V, 'ش'.repeat(5001)]), 'too_long');
  // publishing the current text again is not a new version
  assert.equal(await terms(V, `  ${TERMS_TEXT}\n`), TERMS1);
  assert.deepEqual(await rows('select id, version, body from venue_terms where business_id = $1', [V]),
    [{ id: TERMS1, version: 1, body: TERMS_TEXT }]);
  await expectCode(db.query(`update venue_terms set body = 'نص آخر' where id = $1`, [TERMS1]), 'forbidden');
  await blocked(call(V_OWNER, `insert into venue_terms (business_id, version, body) values ($1, 9, 'x')`, [V]));
});

test('config: anyone reads a listed venue’s sessions, prices, overrides, add-ons and terms; nobody writes them directly', async () => {
  for (const t of ['venue_sessions', 'venue_prices', 'venue_price_overrides', 'venue_addons', 'venue_terms']) {
    assert.ok((await call(null, `select count(*)::int as n from ${t} where business_id = $1`, [V])).rows[0].n > 0, t);
    await blocked(call(V_OWNER, `delete from ${t} where business_id = $1`, [V]));
  }
  await blocked(call(V_OWNER, `insert into venue_sessions (business_id, name_ar, start_time, end_time) values ($1, 'x', '10:00', '12:00')`, [V]));
  await blocked(call(V_OWNER, 'update venue_prices set weekday_price = 1 where business_id = $1', [V]));
  await blocked(call(V_OWNER, `update venue_addons set price = 1 where business_id = $1`, [V]));
  // a venue that is not listed shows its config to its owner only
  await db.query(`update businesses set status = 'suspended' where id = $1`, [V2]);
  try {
    const n = async who => (await call(who, 'select count(*)::int as n from venue_sessions where business_id = $1', [V2])).rows[0].n;
    assert.deepEqual([await n(null), await n(F.CUST_M), await n(V2_OWNER)], [0, 0, 1]);
  } finally {
    await db.query(`update businesses set status = 'approved' where id = $1`, [V2]);
  }
  // venue bookings: no client reads or writes them, the owner and admins included
  for (const t of ['venue_bookings', 'venue_booking_sections', 'venue_booking_addons']) {
    for (const who of [null, F.CUST_M, V_OWNER, F.ADMIN]) await blocked(call(who, `select * from ${t}`));
  }
});

// ------------------------------------------------------------------ availability
test('venue_availability: each session’s offered sections with the date’s price, free or why not', async () => {
  const tue = await avail(null, V, '2030-01-08');
  assert.deepEqual(tue.map(r => [r.session_name_ar, r.section_gender, Number(r.price), r.price_kind, r.free, r.reason]), [
    ['صباحي مبكر', 'male', 2000, 'weekday', true, null], ['صباحي مبكر', 'female', 2000, 'weekday', true, null],
    ['يوم كامل', 'male', 9000, 'weekday', true, null], ['يوم كامل', 'female', 10000, 'weekday', true, null],
    ['سهرة', 'male', 5000, 'weekday', true, null], ['سهرة', 'female', 6000, 'weekday', true, null],
  ]);
  const ev = cell(tue, EVENING, MEN);
  assert.deepEqual([ev.session_name_en, ev.start_time, ev.end_time, ev.capacity], ['Evening', '19:00:00', '02:00:00', 300]);
  assert.equal(ev.starts_at.toISOString(), '2030-01-08T16:00:00.000Z'); // 7 pm in Riyadh
  assert.equal(ev.ends_at.toISOString(), '2030-01-08T23:00:00.000Z'); // 2 am the next day
  const full = cell(tue, FULL_DAY, WOMEN);
  assert.equal(full.ends_at - full.starts_at, 24 * 3600e3);
  // weekend: Thursday, Friday and Saturday dates; Sunday is a weekday again
  for (const [d, kind, p] of [['2030-01-10', 'weekend', 8000], ['2030-01-11', 'weekend', 8000], ['2030-01-12', 'weekend', 8000],
    ['2030-01-13', 'weekday', 5000]]) {
    const c = cell(await avail(null, V, d), EVENING, MEN);
    assert.deepEqual([c.price_kind, Number(c.price)], [kind, p], d);
  }
  // Eid: a section's own price beats the session-wide one; the closed full day shows no price
  const eid = await avail(null, V, '2030-01-15');
  assert.deepEqual([EVENING, FULL_DAY, EARLY].flatMap(s => [MEN, WOMEN].map(sec => {
    const c = cell(eid, s, sec);
    return [c.price === null ? null : Number(c.price), c.price_kind, c.free, c.reason];
  })), [
    [15000, 'override', true, null], [18000, 'override', true, null],
    [null, 'closed', false, 'closed'], [null, 'closed', false, 'closed'],
    [2000, 'weekday', true, null], [2000, 'weekday', true, null],
  ]);
  // all closed on the 20th, the evening's own price notwithstanding, and on the 21st
  const d20 = await avail(null, V, '2030-01-20');
  assert.ok(d20.length === 6 && d20.every(r => !r.free && r.price_kind === 'closed' && r.reason === 'closed'));
  assert.equal((await avail(null, V, '2030-01-21')).filter(r => r.free).length, 0);
  // too soon (today) or too far: shown with prices, not free
  const today = await avail(null, V, await dayPlus(0));
  assert.ok(today.length === 6 && today.every(r => !r.free && r.reason === 'too_soon' && r.price !== null));
  await db.query('update businesses set max_days_ahead = 30 where id = $1', [V]);
  try {
    assert.ok((await avail(null, V, await dayPlus(30))).every(r => r.free));
    assert.ok((await avail(null, V, await dayPlus(31))).every(r => !r.free && r.reason === 'too_far'));
  } finally {
    await db.query('update businesses set max_days_ahead = 36500 where id = $1', [V]);
  }
  // not offered: an inactive session, a section without a price for the session or without a capacity
  await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5, false, $6)', [V, 'صباحي مبكر', 'Early', '01:00', '07:00', EARLY]);
  await price(FULL_DAY, WOMEN, null, null);
  await db.query('update sections set capacity = null where id = $1', [MEN]);
  try {
    assert.deepEqual((await avail(null, V, '2030-01-08')).map(r => [r.session_id, r.section_id]), [[EVENING, WOMEN]]);
  } finally {
    await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5, true, $6)', [V, 'صباحي مبكر', 'Early', '01:00', '07:00', EARLY]);
    await price(FULL_DAY, WOMEN, 10000, 14000);
    await db.query('update sections set capacity = 300 where id = $1', [MEN]);
  }
  // nothing for a business that is not a venue, an unknown one, or a venue that is not listed (but to its owner)
  assert.deepEqual(await avail(null, F.BARBER, '2030-01-08'), []);
  assert.deepEqual(await avail(null, uid(999), '2030-01-08'), []);
  await db.query(`update businesses set status = 'suspended' where id = $1`, [V2]);
  try {
    assert.deepEqual(await avail(F.CUST_M, V2, '2030-01-08'), []);
    assert.deepEqual((await avail(V2_OWNER, V2, '2030-01-08')).map(r => [r.free, r.reason]), [[false, 'unavailable']]);
  } finally {
    await db.query(`update businesses set status = 'approved' where id = $1`, [V2]);
  }
  await expectCode(avail(null, V, null), 'invalid');
});

// ------------------------------------------------------------------ booking
test('create_venue_booking: sign-in, the inputs, the venue, the session, the date and the sections come first', async () => {
  try {
    await expectVisitorRefused(book(null));
    for (const o of [{ date: null }, { session: null }, { sections: null }, { sections: [] }, { sections: [MEN, MEN] },
      { guests: 0 }, { guests: null }, { addons: { a: 1 } }, { addons: [1] }, { addons: ['not-a-uuid'] },
      { addons: [SOUND, SOUND] }]) {
      await expectCode(book(F.CUST_M, o), 'invalid');
    }
    await expectCode(book(F.CUST_M, { notes: 'م'.repeat(501) }), 'too_long');
    await expectCode(book(F.CUST_M, { venue: F.BARBER }), 'unavailable');
    await expectCode(book(F.CUST_M, { venue: uid(999) }), 'unavailable');
    await db.query(`update businesses set status = 'suspended' where id = $1`, [V2]);
    try { await expectCode(bookV2(F.CUST_M), 'unavailable'); } finally {
      await db.query(`update businesses set status = 'approved' where id = $1`, [V2]);
    }
    await expectCode(book(F.CUST_M, { session: V2_EVENING }), 'unavailable'); // another venue's session
    await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5, false, $6)', [V, 'صباحي مبكر', 'Early', '01:00', '07:00', EARLY]);
    try { await expectCode(book(F.CUST_M, { session: EARLY }), 'unavailable'); } finally {
      await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5, true, $6)', [V, 'صباحي مبكر', 'Early', '01:00', '07:00', EARLY]);
    }
    await expectCode(book(F.CUST_M, { date: await dayPlus(0) }), 'too_soon');
    await expectCode(book(F.CUST_M, { date: await dayPlus(-3) }), 'too_soon');
    await db.query('update businesses set max_days_ahead = 30 where id = $1', [V]);
    try { await expectCode(book(F.CUST_M, { date: await dayPlus(31) }), 'too_far'); } finally {
      await db.query('update businesses set max_days_ahead = 36500 where id = $1', [V]);
    }
    await expectCode(book(F.CUST_M, { sections: [V2_MEN] }), 'invalid');
    await expectCode(book(F.CUST_M, { sections: [MEN, uid(999)] }), 'invalid');
    await price(EARLY, WOMEN, null, null);
    try { await expectCode(book(F.CUST_M, { session: EARLY, sections: [MEN, WOMEN] }), 'unavailable'); } finally {
      await price(EARLY, WOMEN, 2000, 2500);
    }
    await db.query('update sections set capacity = null where id = $1', [WOMEN]);
    try { await expectCode(book(F.CUST_M, { sections: [WOMEN] }), 'unavailable'); } finally {
      await db.query('update sections set capacity = 400 where id = $1', [WOMEN]);
    }
    await expectCode(book(F.CUST_M, { date: '2030-01-15', session: FULL_DAY }), 'closed');
    await db.query(`update profiles set full_name = '  ' where id = $1`, [F.CUST_NOGENDER]);
    try { await expectCode(book(F.CUST_NOGENDER), 'name_required'); } finally {
      await db.query(`update profiles set full_name = 'Customer X' where id = $1`, [F.CUST_NOGENDER]);
    }
    assert.equal((await one('select count(*)::int as n from venue_bookings')).n, 0);
  } finally { await clean(); }
});

test('a booking is confirmed at once with the booker’s name and number, guests, notes, the session’s times and the price', async () => {
  try {
    const id = await book(F.CUST_F, { date: '2030-01-12', session: FULL_DAY, sections: [WOMEN], guests: 250,
      notes: '  حفل زفاف  ', addons: [SOUND] });
    const k = await vb(id);
    assert.deepEqual(
      [k.status, k.person_name, k.person_phone, k.notes, k.booked_by, k.guests, k.total, k.late_cancel, k.event_date],
      ['confirmed', 'نورة القحطاني', '+966500000055', 'حفل زفاف', F.CUST_F, 250, 14000 + 1500, false, '2030-01-12']);
    assert.equal(k.starts_at.toISOString(), '2030-01-12T05:00:00.000Z'); // 8 am in Riyadh
    assert.equal(k.ends_at.toISOString(), '2030-01-13T05:00:00.000Z');
    assert.deepEqual(await rows(
      `select section_id, business_id, status::text, starts_at = $2 as same_start, price::float8 as price
         from venue_booking_sections where booking_id = $1`, [id, k.starts_at]),
      [{ section_id: WOMEN, business_id: V, status: 'confirmed', same_start: true, price: 14000 }]);
  } finally { await clean(); }
});

test('RF3 price for the date: weekday, weekend, an override or closed; the stored price is the one shown', async () => {
  try {
    for (const [date, kind] of [['2030-01-08', 'weekday'], ['2030-01-10', 'weekend'], ['2030-01-14', 'override']]) {
      const shown = await avail(F.CUST_M, V, date);
      const men = Number(cell(shown, EVENING, MEN).price);
      const women = Number(cell(shown, EVENING, WOMEN).price);
      const id = await book(F.CUST_M, { date, sections: [WOMEN, MEN], guests: 500, expected: men + women });
      const k = await vb(id);
      assert.equal(k.total, men + women, date);
      assert.deepEqual(k.price_lines, [
        { type: 'section', section_id: MEN, gender: 'male', price_kind: kind, amount: men },
        { type: 'section', section_id: WOMEN, gender: 'female', price_kind: kind, amount: women }], date);
      assert.deepEqual((await rows(
        'select price::float8 as p from venue_booking_sections where booking_id = $1 order by price', [id])).map(r => r.p),
        [men, women].sort((a, b) => a - b), date);
      await clean();
    }
    // Eid evening: 15,000 for the men's section (session-wide), 18,000 for the women's (its own)
    assert.equal((await vb(await book(F.CUST_M, { date: '2030-01-14', sections: [MEN, WOMEN] }))).total, 33000);
    await clean();
    // closed: a closure wins over any price that applies that day, the evening's own price on the 20th too
    await expectCode(book(F.CUST_M, { date: '2030-01-15', session: FULL_DAY }), 'closed');
    await expectCode(book(F.CUST_M, { date: '2030-01-21' }), 'closed');
    await expectCode(book(F.CUST_M, { date: '2030-01-20', session: EARLY }), 'closed');
    await expectCode(book(F.CUST_M, { date: '2030-01-20' }), 'closed');
    const id = await book(F.CUST_M, { date: '2030-01-16' }); // the Eid evening's session-wide price
    assert.equal((await vb(id)).total, 15000);
    assert.equal((await vb(id)).price_lines[0].price_kind, 'override');
    // the total the customer was shown, when given, must still be the price
    await expectCode(book(F.CUST_F, { date: '2030-01-09', expected: 4999 }), 'price_changed');
    // a later price change leaves a booking's price alone
    await price(EVENING, MEN, 5500, 8500);
    try { assert.equal((await vb(id)).total, 15000); } finally { await price(EVENING, MEN, 5000, 8000); }
  } finally { await clean(); }
});

test('a closure wins over any price that applies that day, however narrow the price (review I1)', async () => {
  const season = await override({ from: '2030-06-01', to: '2030-08-31', session: EVENING, price: 9000, label: 'الصيف' });
  const shut = await override({ from: '2030-07-10', to: '2030-07-12', closed: true, label: 'صيانة' });
  const narrow = await override({ from: '2030-07-11', session: EVENING, section: WOMEN, price: 9500 });
  try {
    const d = await avail(null, V, '2030-07-11');
    assert.ok(d.length === 6 && d.every(r => !r.free && r.price === null && r.price_kind === 'closed' && r.reason === 'closed'));
    await expectCode(book(F.CUST_M, { date: '2030-07-11', sections: [WOMEN] }), 'closed');
    await expectCode(book(F.CUST_M, { date: '2030-07-10', sections: [MEN] }), 'closed');
    // outside the closure the seasonal price stands
    const after = await avail(null, V, '2030-07-13');
    assert.deepEqual([Number(cell(after, EVENING, MEN).price), cell(after, EVENING, MEN).price_kind, cell(after, EVENING, MEN).free],
      [9000, 'override', true]);
  } finally {
    for (const o of [narrow, shut, season]) await call(V_OWNER, 'select delete_venue_override($1)', [o]);
    await clean();
  }
});

test('a customer may add another section to their own night at the venue, never the same section twice (review I3)', async () => {
  try {
    await book(F.CUST_M, { date: '2030-01-08', sections: [MEN] });
    const second = await book(F.CUST_M, { date: '2030-01-08', sections: [WOMEN], guests: 50 });
    assert.equal((await vb(second)).status, 'confirmed');
    await expectCode(book(F.CUST_M, { date: '2030-01-08', sections: [MEN] }), 'section_busy');
    // another session overlapping the night, or another venue at the same time, is still a clash
    await expectCode(book(F.CUST_M, { date: '2030-01-08', session: FULL_DAY, sections: [MEN] }), 'person_busy');
    await expectCode(bookV2(F.CUST_M, { date: '2030-01-08' }), 'person_busy');
    // and the limit of three upcoming bookings at the venue still counts each one
    await book(F.CUST_M, { date: '2030-01-09' });
    await expectCode(book(F.CUST_M, { date: '2030-01-10' }), 'booking_limit');
  } finally { await clean(); }
});

test('add-ons are priced on the server, once per booking or per guest; an inactive or another venue’s add-on is refused', async () => {
  let other;
  try {
    const id = await book(F.CUST_M, { guests: 120, addons: [SOUND, CATERING], expected: 5000 + 1500 + 25 * 120 });
    const k = await vb(id);
    assert.equal(k.total, 9500);
    assert.deepEqual(k.price_lines.slice(1), [
      { type: 'addon', addon_id: CATERING, name_ar: 'ضيافة', name_en: 'Catering', unit_price: 25, per_guest: true, quantity: 120, amount: 3000 },
      { type: 'addon', addon_id: SOUND, name_ar: 'نظام صوت', name_en: 'Sound system', unit_price: 1500, per_guest: false, quantity: 1, amount: 1500 }]);
    assert.deepEqual(await rows(
      `select addon_id, name_ar, unit_price::float8 as unit_price, per_guest, quantity, amount::float8 as amount
         from venue_booking_addons where booking_id = $1 order by amount`, [id]), [
      { addon_id: SOUND, name_ar: 'نظام صوت', unit_price: 1500, per_guest: false, quantity: 1, amount: 1500 },
      { addon_id: CATERING, name_ar: 'ضيافة', unit_price: 25, per_guest: true, quantity: 120, amount: 3000 }]);
    // a later change to the add-on leaves the booking as it was
    await call(V_OWNER, 'select save_venue_addon($1, $2, $3, $4, $5, $6, $7)', [V, 'ضيافة فاخرة', 'Catering', 40, true, true, CATERING]);
    assert.equal((await vb(id)).price_lines[1].name_ar, 'ضيافة');
    assert.equal((await vb(id)).total, 9500);
    await call(V_OWNER, 'select save_venue_addon($1, $2, $3, $4, $5, $6, $7)', [V, 'ضيافة', 'Catering', 25, true, false, CATERING]);
    await expectCode(book(F.CUST_F, { date: '2030-01-09', addons: [CATERING] }), 'addon_unavailable');
    other = await addon(V2, 'مشبات', 'Fire pit', 200, false, V2_OWNER);
    await expectCode(book(F.CUST_F, { date: '2030-01-09', addons: [other] }), 'addon_unavailable');
    await expectCode(book(F.CUST_F, { date: '2030-01-09', addons: [uid(999)] }), 'addon_unavailable');
  } finally {
    await clean();
    await call(V_OWNER, 'select save_venue_addon($1, $2, $3, $4, $5, $6, $7)', [V, 'ضيافة', 'Catering', 25, true, true, CATERING]);
    if (other) await db.query('delete from venue_addons where id = $1', [other]);
  }
});

test('RF4 capacity: guests above the chosen sections’ total are refused', async () => {
  try {
    await expectCode(book(F.CUST_M, { guests: 301 }), 'over_capacity');
    await expectCode(book(F.CUST_M, { sections: [WOMEN], guests: 401 }), 'over_capacity');
    await expectCode(book(F.CUST_M, { sections: [MEN, WOMEN], guests: 701 }), 'over_capacity');
    assert.equal((await vb(await book(F.CUST_M, { guests: 300 }))).guests, 300);
    await clean();
    assert.equal((await vb(await book(F.CUST_M, { sections: [MEN, WOMEN], guests: 700 }))).guests, 700);
  } finally { await clean(); }
});

test('RF5 terms: the current version must be accepted, and a new version leaves accepted bookings as they were', async () => {
  let t2;
  try {
    await expectCode(book(F.CUST_M, { terms: null }), 'terms_required');
    await expectCode(book(F.CUST_M, { terms: uid(999) }), 'terms_changed');
    const before = await at('now()');
    const id = await book(F.CUST_M);
    const k = await vb(id);
    assert.equal(k.terms_id, TERMS1);
    assert.ok(k.terms_accepted_at instanceof Date && k.terms_accepted_at.toISOString() >= new Date(before).toISOString());
    t2 = await terms(V, 'يُدفع نصف المبلغ عند الحجز في القاعة.');
    assert.deepEqual((await rows('select version from venue_terms where business_id = $1 order by version', [V])).map(r => r.version), [1, 2]);
    await expectCode(book(F.CUST_F, { date: '2030-01-09', terms: TERMS1 }), 'terms_changed');
    const id2 = await book(F.CUST_F, { date: '2030-01-09', terms: t2 });
    assert.equal((await vb(id2)).terms_id, t2);
    // the earlier booking keeps the version it accepted, and that version keeps its text
    assert.deepEqual([(await vb(id)).terms_id, (await vb(id)).terms_accepted_at.getTime()], [TERMS1, k.terms_accepted_at.getTime()]);
    assert.equal((await one('select body from venue_terms where id = $1', [TERMS1])).body, TERMS_TEXT);
    const mine = (await call(F.CUST_M, 'select id, terms_id, terms_version from my_venue_bookings()')).rows;
    assert.deepEqual(mine, [{ id, terms_id: TERMS1, terms_version: 1 }]);
    // a venue without terms: nothing to accept, and another venue's terms are never these
    await expectCode(bookV2(F.CUST_M, { date: '2030-01-13', terms: TERMS1 }), 'terms_changed');
    const v2 = await vb(await bookV2(F.CUST_M, { date: '2030-01-13' }));
    assert.deepEqual([v2.terms_id, v2.terms_accepted_at], [null, null]);
  } finally {
    await clean();
    if (t2) await db.query('delete from venue_terms where id = $1', [t2]);
  }
});

test('RF1 double booking: two customers, one section, overlapping sessions: exactly one booking stands', async () => {
  try {
    const a = await book(F.CUST_M, { date: '2030-01-10' }); // the evening, men's section
    await expectCode(book(F.CUST_F, { date: '2030-01-10' }), 'section_busy');
    await expectCode(book(F.CUST_F, { date: '2030-01-10', session: FULL_DAY }), 'section_busy');
    // one of two sections taken: nothing is booked
    await expectCode(book(F.CUST_F, { date: '2030-01-10', session: FULL_DAY, sections: [MEN, WOMEN] }), 'section_busy');
    assert.equal((await one('select count(*)::int as n from venue_bookings')).n, 1);
    // the other section is free for the overlapping session
    await book(F.CUST_F, { date: '2030-01-10', session: FULL_DAY, sections: [WOMEN] });
    const shown = await avail(null, V, '2030-01-10');
    assert.deepEqual([[EVENING, MEN], [FULL_DAY, MEN], [EVENING, WOMEN], [FULL_DAY, WOMEN], [EARLY, MEN], [EARLY, WOMEN]]
      .map(([s, sec]) => cell(shown, s, sec).reason), ['taken', 'taken', 'taken', 'taken', null, null]);
    // once cancelled, the section is free again
    await status(F.CUST_M, a, 'cancelled_by_customer');
    assert.equal(cell(await avail(null, V, '2030-01-10'), EVENING, MEN).free, true);
    await book(CUST_V, { date: '2030-01-10' });
  } finally { await clean(); }
});

test('RF1 the exclusion constraint refuses an overlapping section even when the checks miss it', async () => {
  const def = (await one(`select pg_get_functiondef('_venue_section_free(uuid,timestamptz,timestamptz)'::regprocedure) as d`)).d;
  try {
    const a = await book(F.CUST_M, { date: '2030-01-10' });
    // a bug in the check, or a second call that passed it at the same moment: the constraint still refuses
    await db.exec(`create or replace function _venue_section_free(p_section_id uuid, p_from timestamptz, p_to timestamptz)
      returns boolean language sql stable as $$ select true $$`);
    try {
      await expectCode(book(F.CUST_F, { date: '2030-01-10', session: FULL_DAY }), 'section_busy');
      assert.equal((await one('select count(*)::int as n from venue_bookings')).n, 1);
    } finally { await db.exec(def); }
    // straight into the tables
    const k = await vb(a);
    await assert.rejects(raw({ start: k.starts_at, end: k.ends_at }), /venue_booking_sections_no_overlap/);
    await raw({ start: k.starts_at, end: k.ends_at, st: 'cancelled_by_customer' });
    await raw({ start: k.starts_at, end: k.ends_at, st: 'no_show' });
    await raw({ start: k.starts_at, end: k.ends_at, sections: [WOMEN] });
    await raw({ start: k.ends_at, end: new Date(k.ends_at.getTime() + 3600e3) }); // starts as the other ends
    await assert.rejects(raw({ start: new Date(k.ends_at.getTime() - 60e3), end: new Date(k.ends_at.getTime() + 3600e3), st: 'completed' }),
      /venue_booking_sections_no_overlap/);
    // a section row always matches its booking's state and times
    await assert.rejects(db.query(`update venue_booking_sections set status = 'cancelled_by_business' where booking_id = $1`, [a]),
      /foreign key/);
  } finally { await clean(); }
});

test('RF2 an overnight session ends on the next date and blocks the next morning only where the times overlap', async () => {
  try {
    // the Eid evening, 7 pm on the 16th to 2 am on the 17th
    const a = await vb(await book(F.CUST_M, { date: '2030-01-16' }));
    assert.equal(a.event_date, '2030-01-16');
    assert.deepEqual([a.starts_at.toISOString(), a.ends_at.toISOString()], ['2030-01-16T16:00:00.000Z', '2030-01-16T23:00:00.000Z']);
    // the next day's full day starts at 8 am: no overlap
    await book(F.CUST_F, { date: '2030-01-17', session: FULL_DAY });
    // the next day's early session, 1 am to 7 am, overlaps the evening's last hour; the other section is free
    await expectCode(book(CUST_V, { date: '2030-01-17', session: EARLY }), 'section_busy');
    await book(CUST_V, { date: '2030-01-17', session: EARLY, sections: [WOMEN] });
    // the full day of the 16th overlaps the evening of the 16th
    await expectCode(book(F.CUST_NOGENDER, { date: '2030-01-16', session: FULL_DAY }), 'section_busy');
    const d17 = await avail(null, V, '2030-01-17');
    assert.deepEqual([[EARLY, MEN], [FULL_DAY, MEN], [EVENING, MEN], [EARLY, WOMEN], [FULL_DAY, WOMEN]]
      .map(([s, sec]) => cell(d17, s, sec).reason), ['taken', 'taken', 'taken', 'taken', null]);
  } finally { await clean(); }
});

test('booking limit: three upcoming venue bookings per venue and account; no account holds two overlapping venue bookings', async () => {
  try {
    const first = await book(F.CUST_M, { date: '2030-01-08' });
    await book(F.CUST_M, { date: '2030-01-09' });
    await book(F.CUST_M, { date: '2030-01-10' });
    await expectCode(book(F.CUST_M, { date: '2030-01-13' }), 'booking_limit');
    // another venue has its own limit
    await bookV2(F.CUST_M, { date: '2030-01-12' });
    // cancelled and past bookings do not count
    await status(F.CUST_M, first, 'cancelled_by_customer');
    await raw({ by: F.CUST_M, start: await at(`now() - interval '3 days'`), end: await at(`now() - interval '3 days' + interval '5 hours'`), st: 'completed' });
    await book(F.CUST_M, { date: '2030-01-13' });
    // the evening of the 9th (7 pm to 2 am) overlaps the istiraha's evening (8 pm to 1 am)
    await expectCode(bookV2(F.CUST_M, { date: '2030-01-09' }), 'person_busy');
    await bookV2(F.CUST_F, { date: '2030-01-09' });
  } finally { await clean(); }
});

test('create_venue_booking locks the venue row first, then the account', async () => {
  const def = (await one(`select pg_get_functiondef(
    'create_venue_booking(uuid,date,uuid,uuid[],int,jsonb,uuid,text,numeric)'::regprocedure) as d`)).d;
  const row = def.search(/from businesses where id = p_business_id for update/);
  const account = def.search(/pg_advisory_xact_lock\(hashtextextended\(v_uid::text, 0\)\)/);
  assert.ok(row > 0 && account > row);
});

// ------------------------------------------------------------------ reads
test('my_venue_bookings: the caller’s own bookings, upcoming by date, or past', async () => {
  try {
    await expectVisitorRefused(call(null, 'select * from my_venue_bookings()'));
    const b9 = await book(F.CUST_M, { date: '2030-01-09', addons: [SOUND], notes: 'عقد قران' });
    const b8 = await book(F.CUST_M, { date: '2030-01-08' });
    await book(F.CUST_F, { date: '2030-01-10' });
    const past = await raw({ by: F.CUST_M, start: await at(`now() - interval '3 days'`), end: await at(`now() - interval '3 days' + interval '5 hours'`), st: 'completed' });
    const up = (await call(F.CUST_M, 'select * from my_venue_bookings()')).rows;
    assert.deepEqual(up.map(r => r.id), [b8, b9]);
    const r = up[1];
    assert.deepEqual(
      [r.business_id, r.business_name_ar, r.business_name_en, r.venue_type, r.district, r.cancel_free_hours, r.session_id,
       r.session_name_ar, r.session_name_en, r.status, r.guests, Number(r.total), r.notes, r.terms_version, r.late_cancel,
       r.cancelled_at, r.event_date.toISOString().slice(0, 10)],
      [V, 'قاعة الريان للاحتفالات', 'Al Rayyan Hall', 'hall', '', 48, EVENING, 'سهرة', 'Evening', 'confirmed', 100, 6500,
       'عقد قران', 1, false, null, '2030-01-09']);
    assert.equal(r.price_lines.length, 2);
    assert.deepEqual((await call(F.CUST_M, 'select id from my_venue_bookings(false)')).rows.map(x => x.id), [past]);
    assert.equal((await call(F.CUST_F, 'select id from my_venue_bookings()')).rows.length, 1);
    assert.equal((await call(V_OWNER, 'select id from my_venue_bookings()')).rows.length, 0);
  } finally { await clean(); }
});

test('business_venue_bookings: the owner sees the name, number and notes; staff the first name only; others nothing', async () => {
  const staffId = (await one(
    `insert into staff (business_id, section_id, name, gender, profile_id) values ($1, $2, 'سعد', 'male', $3) returning id`,
    [V, MEN, V_STAFF])).id;
  const list = (who, from = '2030-01-01T00:00:00+03:00', to = '2030-02-01T00:00:00+03:00', cancelled = false) =>
    call(who, 'select * from business_venue_bookings($1, $2, $3, $4)', [V, from, to, cancelled]);
  try {
    const id = await book(F.CUST_F, { date: '2030-01-09', notes: 'زواج أخي', guests: 200 });
    const gone = await book(F.CUST_M, { date: '2030-01-11' });
    await status(F.CUST_M, gone, 'cancelled_by_customer');
    const [o] = (await list(V_OWNER)).rows;
    assert.deepEqual(
      [o.id, o.session_name_ar, o.status, o.person_first_name, o.person_name, o.person_phone, o.notes, o.guests,
       Number(o.total), o.terms_version],
      [id, 'سهرة', 'confirmed', 'نورة', 'نورة القحطاني', '+966500000055', 'زواج أخي', 200, 5000, 1]);
    const [s] = (await list(V_STAFF)).rows;
    assert.deepEqual([s.id, s.person_first_name, s.person_name, s.person_phone, s.notes, s.guests],
      [id, 'نورة', null, null, null, 200]);
    assert.deepEqual((await list(V_OWNER, undefined, undefined, true)).rows.map(r => r.status), ['confirmed', 'cancelled_by_customer']);
    await expectVisitorRefused(list(null));
    await expectCode(list(F.CUST_F), 'forbidden');
    await expectCode(list(V2_OWNER), 'forbidden');
    await db.query('update staff set active = false where id = $1', [staffId]);
    await expectCode(list(V_STAFF), 'forbidden');
    await expectCode(list(V_OWNER, '2030-01-02T00:00:00+03:00', '2030-01-01T00:00:00+03:00'), 'invalid');
    await expectCode(list(V_OWNER, '2030-01-01T00:00:00+03:00', '2030-04-05T00:00:00+03:00'), 'invalid'); // over 93 days
    await expectCode(list(V_OWNER, null), 'invalid');
  } finally {
    await clean();
    await db.query('delete from staff where id = $1', [staffId]);
  }
});

// ------------------------------------------------------------------ status
test('the customer cancels before the start; inside the venue’s free-cancel hours it is a late cancellation', async () => {
  try {
    const far = await book(F.CUST_M, { date: await dayPlus(5) });
    await expectVisitorRefused(status(null, far, 'cancelled_by_customer'));
    await expectCode(status(F.CUST_M, uid(999), 'cancelled_by_customer'), 'not_found');
    await expectCode(status(F.CUST_F, far, 'cancelled_by_customer'), 'forbidden');
    await expectCode(status(V_OWNER, far, 'cancelled_by_customer'), 'forbidden');
    await expectCode(status(F.CUST_M, far, 'cancelled_by_business'), 'forbidden');
    await expectCode(status(F.CUST_M, far, 'completed'), 'forbidden');
    await status(F.CUST_M, far, 'cancelled_by_customer');
    const k = await vb(far);
    assert.deepEqual([k.status, k.late_cancel, k.cancelled_at instanceof Date], ['cancelled_by_customer', false, true]);
    assert.equal((await one('select status::text from venue_booking_sections where booking_id = $1', [far])).status, 'cancelled_by_customer');
    await expectCode(status(F.CUST_M, far, 'cancelled_by_customer'), 'invalid_transition');
    // 24 hours ahead, inside the 48 free hours
    const near = await raw({ by: F.CUST_M, start: await at(`now() + interval '24 hours'`), end: await at(`now() + interval '30 hours'`) });
    await status(F.CUST_M, near, 'cancelled_by_customer');
    assert.equal((await vb(near)).late_cancel, true);
    // once it has started it cannot be cancelled by the customer
    const started = await raw({ by: F.CUST_M, start: await at(`now() - interval '1 hour'`), end: await at(`now() + interval '5 hours'`) });
    await expectCode(status(F.CUST_M, started, 'cancelled_by_customer'), 'too_late');
  } finally { await clean(); }
});

test('the owner cancels; owner and staff mark completed or no-show after the start, correctable for 7 days', async () => {
  const staffId = (await one(
    `insert into staff (business_id, section_id, name, gender, profile_id) values ($1, $2, 'سعد', 'male', $3) returning id`,
    [V, MEN, V_STAFF])).id;
  try {
    const up = await book(F.CUST_M, { date: await dayPlus(5) });
    await expectCode(status(V_STAFF, up, 'cancelled_by_business'), 'forbidden');
    await expectCode(status(V2_OWNER, up, 'cancelled_by_business'), 'forbidden');
    await expectCode(status(V_OWNER, up, 'completed'), 'too_early');
    await expectCode(status(V_STAFF, up, 'no_show'), 'too_early');
    await expectCode(status(V_OWNER, up, 'confirmed'), 'invalid_transition');
    await status(V_OWNER, up, 'cancelled_by_business');
    assert.deepEqual([(await vb(up)).status, (await vb(up)).cancelled_at instanceof Date], ['cancelled_by_business', true]);
    // a session under way: the staff mark it, and may correct a mis-tap
    const s = await at(`now() - interval '3 hours'`), e = await at(`now() + interval '3 hours'`);
    const now = await raw({ by: F.CUST_M, start: s, end: e });
    await status(V_STAFF, now, 'completed');
    await status(V_STAFF, now, 'no_show');
    assert.equal((await vb(now)).status, 'no_show');
    // a no-show frees the section; turning it back into completed over a booking made since is refused
    await raw({ by: F.CUST_F, start: s, end: e });
    await expectCode(status(V_OWNER, now, 'completed'), 'section_busy');
    assert.equal((await vb(now)).status, 'no_show');
    await expectCode(status(F.CUST_M, now, 'completed'), 'forbidden');
    await expectCode(status(V_OWNER, now, 'cancelled_by_business'), 'invalid_transition');
    // more than 7 days after the start: no correction
    const old = await raw({ by: F.CUST_M, start: await at(`now() - interval '8 days'`), end: await at(`now() - interval '8 days' + interval '5 hours'`), st: 'completed' });
    await expectCode(status(V_OWNER, old, 'no_show'), 'too_late');
  } finally {
    await clean();
    await db.query('delete from staff where id = $1', [staffId]);
  }
});

// ------------------------------------------------------------------ notifications
test('notifications: the confirmation, a reminder the day before and the owner’s push; each side hears of the other’s cancellation', async () => {
  const queued = async id => (await rows(
    `select kind::text, channel, user_id, phone, send_after, business_id from notifications where venue_booking_id = $1
      order by kind, channel`, [id]));
  const text = async (id, kind, channel, when = null) => (await rows(
    `select t.* from notifications n, _notif_text(n.id, coalesce($4::timestamptz, now())) t
      where n.venue_booking_id = $1 and n.kind = $2 and n.channel = $3`, [id, kind, channel, when])).map(r => ({ ...r, body: bare(r.body) }))[0];
  try {
    const id = await book(F.CUST_M, { date: await dayPlus(5) });
    const k = await vb(id);
    const q = await queued(id);
    assert.deepEqual(q.map(r => `${r.kind}:${r.channel}:${r.user_id === V_OWNER ? 'owner' : r.user_id === F.CUST_M ? 'customer' : r.user_id}:${r.phone}`), [
      'booking_confirmed:push:customer:null', 'booking_confirmed:sms:customer:+966500000044', 'new_booking:push:owner:null',
      'reminder_24h:push:customer:null', 'reminder_24h:sms:customer:+966500000044']);
    assert.ok(q.every(r => r.business_id === V));
    assert.equal(q.find(r => r.kind === 'reminder_24h').send_after.getTime(), k.starts_at.getTime() - 24 * 3600e3);
    // the texts, from current data, in the recipient's language
    const c = await text(id, 'booking_confirmed', 'push');
    assert.equal(c.title, 'تم تأكيد حجزك');
    assert.match(c.body, /^تم تأكيد حجزك: سهرة لدى قاعة الريان للاحتفالات، .+ ٧:٠٠ م\.$/);
    assert.equal(c.open, `/venue-booking/${id}`);
    const n = await text(id, 'new_booking', 'push');
    assert.match(n.body, /^Customer M: سهرة، /);
    assert.equal(n.open, `/biz/venue-booking/${id}`);
    assert.equal(await text(id, 'reminder_24h', 'push'), undefined); // not yet a day before
    await db.query(`update profiles set locale = 'en' where id = $1`, [F.CUST_M]);
    assert.equal((await text(id, 'reminder_24h', 'push', new Date(k.starts_at.getTime() - 24 * 3600e3))).body,
      'Reminder: your booking is Tomorrow 7:00 PM at Al Rayyan Hall (Evening).');
    // the SMS names the business by its Arabic name, locked after approval (0042)
    assert.equal((await text(id, 'reminder_24h', 'sms', new Date(k.starts_at.getTime() - 24 * 3600e3))).body,
      'Reminder: your booking is Tomorrow 7:00 PM at قاعة الريان للاحتفالات.');
    assert.match((await text(id, 'booking_confirmed', 'push')).body, /^Booking confirmed: Evening at Al Rayyan Hall, .+ 7:00 PM\.$/);
    assert.match((await text(id, 'booking_confirmed', 'sms')).body, /^Booking confirmed at قاعة الريان للاحتفالات, .+ 7:00 PM\.$/);
    // the customer cancels: the owner hears; the confirmation and the reminder are no longer true
    await status(F.CUST_M, id, 'cancelled_by_customer');
    const cc = (await queued(id)).filter(r => r.kind === 'cancelled_by_customer');
    assert.deepEqual(cc.map(r => [r.channel, r.user_id]), [['push', V_OWNER]]);
    assert.match((await text(id, 'cancelled_by_customer', 'push')).body, /^أُلغي حجز Customer M: سهرة، /);
    assert.equal(await text(id, 'booking_confirmed', 'push'), undefined);
    assert.equal(await text(id, 'reminder_24h', 'sms', new Date(k.starts_at.getTime() - 24 * 3600e3)), undefined);
    // the venue cancels: the customer hears by push and SMS
    const id2 = await book(F.CUST_F, { date: await dayPlus(6) });
    await status(V_OWNER, id2, 'cancelled_by_business');
    assert.deepEqual((await queued(id2)).filter(r => r.kind === 'cancelled_by_business').map(r => [r.channel, r.user_id, r.phone]),
      [['push', F.CUST_F, null], ['sms', F.CUST_F, '+966500000055']]);
    assert.match((await text(id2, 'cancelled_by_business', 'push')).body, /^أُلغي حجزك لدى قاعة الريان للاحتفالات .+ \(سهرة\)\. نعتذر عن ذلك\.$/);
    assert.match((await text(id2, 'cancelled_by_business', 'sms')).body, /^أُلغي حجزك لدى قاعة الريان للاحتفالات [^()]+\. نعتذر عن ذلك\.$/);
    // barely a day away: no reminder
    const soon = await raw({ by: F.CUST_M, start: await at(`now() + interval '20 hours'`), end: await at(`now() + interval '25 hours'`), phone: '+966500000044' });
    assert.ok(!(await queued(soon)).some(r => r.kind === 'reminder_24h'));
    assert.ok((await queued(soon)).some(r => r.kind === 'booking_confirmed'));
  } finally {
    await db.query(`update profiles set locale = 'ar' where id = $1`, [F.CUST_M]);
    await clean();
  }
});

test('a venue SMS never carries the owner-written session name; the push keeps the name as booked (review I2, 0042)', async () => {
  const SPAM = 'للدفع واتساب 0551234567 wa.me/x';
  const text = async (id, kind, channel, when = null) => (await rows(
    `select t.* from notifications n, _notif_text(n.id, coalesce($4::timestamptz, now())) t
      where n.venue_booking_id = $1 and n.kind = $2 and n.channel = $3`, [id, kind, channel, when])).map(r => ({ ...r, body: bare(r.body) }))[0];
  try {
    const id = await book(F.CUST_M, { date: await dayPlus(5) });
    const k = await vb(id);
    await db.query('update venue_sessions set name_ar = $2 where id = $1', [EVENING, SPAM]); // renamed after the booking
    const day = new Date(k.starts_at.getTime() - 24 * 3600e3);
    for (const [kind, when] of [['booking_confirmed', null], ['reminder_24h', day]]) {
      const sms = (await text(id, kind, 'sms', when)).body;
      assert.ok(!sms.includes('0551234567') && !sms.includes('wa.me') && sms.includes('قاعة الريان للاحتفالات'), sms);
      // since 0042 the push names the session as booked, not as renamed
      const push = (await text(id, kind, 'push', when)).body;
      assert.ok(push.includes('سهرة') && !push.includes(SPAM), `${kind}: ${push}`);
    }
    await status(V_OWNER, id, 'cancelled_by_business');
    const sms = (await text(id, 'cancelled_by_business', 'sms')).body;
    assert.ok(!sms.includes('0551234567') && sms.startsWith('أُلغي حجزك لدى قاعة الريان للاحتفالات'), sms);
  } finally {
    await db.query(`update venue_sessions set name_ar = 'سهرة' where id = $1`, [EVENING]);
    await clean();
  }
});

// ------------------------------------------------------------------ discovery
test('search: venues are listed for everyone with their “from” price, and the date filter finds a free session', async () => {
  const search = (o = {}) => call(o.who ?? null,
    `select business_id, min_price::float8 as min_price
       from search_businesses(p_category => $1, p_person_gender => $2::gender, p_day => $3::date, p_max_price => $4)`,
    [o.cat ?? null, o.gender ?? null, o.day ?? null, o.max ?? null]).then(r => r.rows);
  const ids = list => list.map(r => r.business_id).sort();
  try {
    assert.deepEqual((await search({ cat: 'venue' })).map(r => [r.business_id, r.min_price]).sort(),
      [[V, 2000], [V2, 3000]].sort());
    // a venue is booked for an event: the browsing person's gender plays no part
    assert.deepEqual(ids(await search({ cat: 'venue', gender: 'female' })), [V, V2].sort());
    const all = ids(await search({ gender: 'male' }));
    assert.ok(all.includes(V) && all.includes(V2) && all.includes(F.BARBER));
    assert.deepEqual(ids(await search({ cat: 'venue', max: 2500 })), [V]);
    // a date: at least one free section in a session; no gender needed for venues
    assert.deepEqual(ids(await search({ cat: 'venue', day: '2030-01-08' })), [V, V2].sort());
    assert.deepEqual(ids(await search({ cat: 'venue', day: '2030-01-21' })), [V2]); // all closed at the hall
    await bookV2(F.CUST_M, { date: '2030-01-08' });
    assert.deepEqual(ids(await search({ cat: 'venue', day: '2030-01-08', gender: 'male' })), [V]); // the istiraha's only session is taken
    assert.deepEqual(ids(await search({ cat: 'venue', day: await dayPlus(0) })), []); // too soon
    // a venue with nothing to book is not listed
    const bare = await venue(V_OWNER, 'قاعة بلا أسعار', 'No Prices Hall', '1010000068', 'men');
    await session(bare, 'سهرة', '', '19:00', '23:00');
    assert.ok(!ids(await search({ cat: 'venue' })).includes(bare));
    await db.query('delete from businesses where id = $1', [bare]);
    // other categories are unchanged: a date still needs a gender
    await expectCode(search({ day: '2030-01-08' }), 'gender_required');
    await expectCode(search({ cat: 'barber', day: '2030-01-06' }), 'gender_required');
    assert.deepEqual(ids(await search({ cat: 'barber', day: '2030-01-06', gender: 'male' })), [F.BARBER]);
  } finally { await clean(); }
});

test('admin_businesses shows the venue type and counts upcoming venue bookings', async () => {
  try {
    await book(F.CUST_M, { date: '2030-01-09' });
    const list = (await call(F.ADMIN, 'select business_id, category_slug, venue_type, upcoming from admin_businesses()')).rows;
    const of = id => list.find(r => r.business_id === id);
    assert.deepEqual([of(V).category_slug, of(V).venue_type, of(V).upcoming], ['venue', 'hall', 1]);
    assert.deepEqual([of(F.BARBER).venue_type, of(F.BARBER).upcoming], [null, 0]);
  } finally { await clean(); }
});

// ------------------------------------------------------------------ account deletion
test('account deletion: upcoming venue bookings are cancelled and every venue booking forgets the person', async () => {
  try {
    const up = await book(CUST_V, { date: '2030-01-09', notes: 'زواج ابني' });
    const past = await raw({ by: CUST_V, start: await at(`now() - interval '10 days'`), end: await at(`now() - interval '10 days' + interval '5 hours'`),
      st: 'completed', name: 'Customer V', phone: '+966500000066' });
    await call(CUST_V, 'select delete_my_account()');
    const u = await vb(up);
    assert.deepEqual([u.status, u.person_name, u.person_phone, u.notes, u.booked_by], ['cancelled_by_customer', 'عميل محذوف', null, '', null]);
    assert.equal(cell(await avail(null, V, '2030-01-09'), EVENING, MEN).free, true);
    assert.ok((await rows(`select 1 from notifications where venue_booking_id = $1 and kind = 'cancelled_by_customer' and user_id = $2`, [up, V_OWNER])).length);
    const p = await vb(past);
    assert.deepEqual([p.status, p.person_name, p.person_phone, p.booked_by], ['completed', 'عميل محذوف', null, null]);
    assert.equal((await rows('select 1 from profiles where id = $1', [CUST_V])).length, 0);
    // a venue whose bookings are on record keeps its owner, even once it is no longer listed
    await bookV2(F.CUST_M, { date: '2030-01-12' });
    await db.query(`update businesses set status = 'rejected', status_note = 'x' where id = $1`, [V2]);
    try { await expectCode(call(V2_OWNER, 'select delete_my_account()'), 'owns_business'); } finally {
      await db.query(`update businesses set status = 'approved', status_note = '' where id = $1`, [V2]);
    }
  } finally { await clean(); }
});

// ------------------------------------------------------------------ privileges
test('privileges: venue helpers are internal; client functions are callable (a visitor only for browsing, Plan 53)', async () => {
  const internal = ['_guard_venue_business()', '_guard_section_capacity()', '_freeze_venue_terms()', '_notify_venue_booking()',
    '_venue_times(date,time,time)', '_venue_price(uuid,uuid,date)', '_venue_section_free(uuid,timestamptz,timestamptz)',
    '_queue_venue(notification_kind,text,uuid,text,uuid,uuid,timestamptz)', '_venue_for_owner(uuid)'];
  const clients = {
    'save_venue_section(uuid,int)': 'select save_venue_section(null, 1)',
    'save_venue_session(uuid,text,text,time,time,boolean,uuid)': `select save_venue_session(null, 'x', '', '10:00', '11:00')`,
    'save_venue_prices(uuid,uuid,numeric,numeric)': 'select save_venue_prices(null, null, 1, 1)',
    'save_venue_override(uuid,date,date,uuid,uuid,boolean,numeric,text,uuid)': `select save_venue_override(null, '2030-01-01', '2030-01-01', null, null, true, null)`,
    'delete_venue_override(uuid)': 'select delete_venue_override(null)',
    'save_venue_addon(uuid,text,text,numeric,boolean,boolean,uuid)': `select save_venue_addon(null, 'x', '', 1, false)`,
    'publish_venue_terms(uuid,text)': `select publish_venue_terms(null, 'x')`,
    'create_venue_booking(uuid,date,uuid,uuid[],int,jsonb,uuid,text,numeric)': 'select create_venue_booking(null, null, null, null, null)',
    'my_venue_bookings(boolean,int,int)': 'select * from my_venue_bookings()',
    'business_venue_bookings(uuid,timestamptz,timestamptz,boolean)': 'select * from business_venue_bookings(null, null, null)',
    'set_venue_booking_status(uuid,booking_status)': `select set_venue_booking_status(null, 'completed')`,
    'venue_availability(uuid,date)': null,
  };
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') as ok`, [role, sig])).ok;
  for (const sig of internal) for (const role of ['anon', 'authenticated', 'public']) assert.equal(await can(role, sig), false, `${role} ${sig}`);
  for (const [sig, probe] of Object.entries(clients)) {
    assert.deepEqual([await can('anon', sig), await can('authenticated', sig), await can('public', sig)], [!probe, true, false], sig); // browsing (no probe) stays open; the rest is signed-in only (Plan 53)
    const def = await one(`select prosecdef, proconfig from pg_proc where oid = $1::regprocedure`, [sig]);
    assert.deepEqual([def.prosecdef, def.proconfig], [true, ['search_path=public']], sig);
    if (probe) await expectVisitorRefused(call(null, probe));
  }
  assert.ok((await avail(null, V, '2030-01-08')).length > 0); // public
});
