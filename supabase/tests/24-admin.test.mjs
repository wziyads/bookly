import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const setStatus = (uid, id, status, note) => as(db, uid,
  note === undefined ? 'select admin_set_business_status($1, $2::business_status)' : 'select admin_set_business_status($1, $2::business_status, $3)',
  note === undefined ? [id, status] : [id, status, note]);
const list = async (status) => (await as(db, F.ADMIN,
  status ? 'select * from admin_businesses($1::business_status)' : 'select * from admin_businesses()', status ? [status] : [])).rows;
const searchIds = async () => (await as(db, null, 'select business_id from search_businesses()')).rows.map((r) => r.business_id);
const statusOf = async (id) => (await db.query('select status, status_note, status_changed_at from businesses where id = $1', [id])).rows[0];
const isha = async (biz, day) => {
  const rows = (await db.query(`select to_char(win_start at time zone 'Asia/Riyadh', 'HH24:MI') s from _prayer_windows($1, $2, $3)`,
    [biz, ry(`${day} 00:00`), ry(`${day} 23:59`)])).rows.map((r) => r.s);
  return rows[rows.length - 1];
};
const city = (uid, args) => as(db, uid, 'select admin_save_city($1, $2, $3, $4, $5, $6, $7::jsonb) as id',
  [args.id ?? null, args.slug, args.ar, args.en, args.lat, args.lng, args.prayer === undefined ? null : JSON.stringify(args.prayer)]);
const prayerDay = (day) => {
  const t = (h) => `${day}T${h}:00+03:00`;
  return { day, fajr: t('05:30'), dhuhr: t('12:00'), asr: t('15:00'), maghrib: t('17:30'), isha: t('19:00') };
};

test('every admin function refuses non-admins, and anonymous callers must sign in', async () => {
  const calls = [
    ['select * from admin_businesses()', []],
    ['select admin_set_business_status($1, \'approved\')', [F.PENDING_BIZ]],
    ['select admin_set_period($1, \'2030-01-01\', \'2030-01-29\')', ['00000000-0000-0000-0000-000000000000']],
    ['select admin_save_city(null, \'x-city\', \'س\', \'X\', 26, 44, null)', []],
    ['select admin_save_category(\'spa\', \'سبا\', \'Spa\')', []],
  ];
  for (const [sql, params] of calls) {
    await expectCode(as(db, F.CUST_M, sql, params), 'forbidden');
    await expectCode(as(db, F.OWNER2, sql, params), 'forbidden');
    await expectCode(as(db, null, sql, params), 'auth_required');
  }
  assert.equal((await statusOf(F.PENDING_BIZ)).status, 'pending');
});

test('the admin list puts pending businesses first, with the owner and counts', async () => {
  const rows = await list();
  assert.equal(rows[0].business_id, F.PENDING_BIZ);
  assert.equal(rows[0].owner_name, 'Owner Two');
  assert.equal(rows[0].services, 0);
  const barber = rows.find((r) => r.business_id === F.BARBER);
  assert.equal(barber.services, 1);
  assert.equal(barber.staff, 2);
  assert.equal(barber.cr_number, '1010000000');
  assert.ok(!(await list('approved')).some((r) => r.business_id === F.PENDING_BIZ));
  assert.deepEqual((await list('pending')).map((r) => r.business_id), [F.PENDING_BIZ]);
});

test('approve lists a business, suspend hides it and stops bookings, reinstate brings it back', async () => {
  const visible = async (id) => (await as(db, null, 'select id from businesses where id = $1', [id])).rows.length === 1;
  assert.equal(await visible(F.PENDING_BIZ), false);
  await setStatus(F.ADMIN, F.PENDING_BIZ, 'approved');
  assert.equal(await visible(F.PENDING_BIZ), true);
  assert.ok((await statusOf(F.PENDING_BIZ)).status_changed_at);

  await setStatus(F.ADMIN, F.BARBER, 'suspended', 'شكاوى متكررة');
  assert.ok(!(await searchIds()).includes(F.BARBER));
  await expectCode(as(db, F.CUST_M, 'select create_booking($1, $2, $3)', [F.HAIRCUT, ry('2030-01-06 09:00'), F.S1]), 'unavailable');
  assert.equal((await statusOf(F.BARBER)).status_note, 'شكاوى متكررة');

  await setStatus(F.ADMIN, F.BARBER, 'approved');
  assert.ok((await searchIds()).includes(F.BARBER));
  assert.equal((await statusOf(F.BARBER)).status_note, '');
  await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
});

test('rejecting or suspending needs a reason of at most 300 characters; other moves are refused', async () => {
  await expectCode(setStatus(F.ADMIN, F.PENDING_BIZ, 'rejected', ''), 'note_required');
  await expectCode(setStatus(F.ADMIN, F.PENDING_BIZ, 'rejected', '   '), 'note_required');
  await expectCode(setStatus(F.ADMIN, F.PENDING_BIZ, 'rejected'), 'note_required');
  await expectCode(setStatus(F.ADMIN, F.BARBER, 'suspended', 'x'.repeat(301)), 'too_long');
  await expectCode(setStatus(F.ADMIN, F.PENDING_BIZ, 'pending'), 'invalid');
  await expectCode(setStatus(F.ADMIN, F.BARBER, 'approved'), 'invalid_transition');
  await expectCode(setStatus(F.ADMIN, '00000000-0000-0000-0000-00000000dead', 'approved'), 'not_found');
  await setStatus(F.ADMIN, F.PENDING_BIZ, 'rejected', '  السجل التجاري غير صحيح  ');
  assert.equal((await statusOf(F.PENDING_BIZ)).status_note, 'السجل التجاري غير صحيح');
  await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
});

test('the owner reads the reason but cannot change it or the status', async () => {
  await db.query(`update businesses set status = 'rejected', status_note = 'ناقص' where id = $1`, [F.PENDING_BIZ]);
  // 0054: not from the table (no client role selects status_note), through my_businesses
  await assert.rejects(as(db, F.OWNER2, 'select status_note from businesses where id = $1', [F.PENDING_BIZ]), /permission denied/);
  const mine = await as(db, F.OWNER2, 'select business_id, status, status_note from my_businesses()');
  assert.deepEqual(mine.rows.find((x) => x.business_id === F.PENDING_BIZ), { business_id: F.PENDING_BIZ, status: 'rejected', status_note: 'ناقص' });
  await expectCode(as(db, F.OWNER2, `update businesses set status_note = '' where id = $1`, [F.PENDING_BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'approved' where id = $1`, [F.PENDING_BIZ]), 'forbidden');
  await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
});

test('upcoming counts confirmed future bookings only', async () => {
  const id = (await as(db, F.CUST_M, 'select create_booking($1, $2, $3) as id', [F.HAIRCUT, ry('2030-01-06 09:00'), F.S1])).rows[0].id;
  const id2 = (await as(db, F.CUST_M, 'select create_booking($1, $2, $3, $4, $5, $6) as id',
    [F.HAIRCUT, ry('2030-01-06 10:00'), F.S1, 'ضيف', '0500000077', 'male'])).rows[0].id;
  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [id2]);
  assert.equal((await list()).find((r) => r.business_id === F.BARBER).upcoming, 1);
  await db.query('delete from bookings where id in ($1, $2)', [id, id2]);
});

test('moving Ramadan moves the Ramadan schedule and the 120-minute Isha', async () => {
  const rid = (await db.query(`insert into calendar_periods (kind, hijri_year, starts_on, ends_on)
    values ('ramadan', 1451, '2030-01-07', '2030-02-05') returning id`)).rows[0].id;
  await db.query(`insert into calendar_periods (kind, hijri_year, starts_on, ends_on) values ('eid_fitr', 1451, '2030-02-06', '2030-02-08')`);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time, schedule) values ($1, 0, '20:00', '23:00', 'ramadan')`, [F.S2]);
  const shiftOf = async () => (await db.query(`select to_char(shift_start at time zone 'Asia/Riyadh', 'HH24:MI') s from _staff_shifts($1, '2030-01-06')`, [F.S2])).rows.map((r) => r.s);

  assert.equal(await isha(F.BARBER, '2030-01-06'), '19:00');
  assert.equal(await isha(F.BARBER, '2030-01-07'), '19:30');
  assert.deepEqual(await shiftOf(), ['16:00']);

  await as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2030-01-06', '2030-02-04']);
  assert.equal(await isha(F.BARBER, '2030-01-06'), '19:30');
  assert.deepEqual(await shiftOf(), ['20:00']);
  assert.equal((await db.query('select adjusted from calendar_periods where id = $1', [rid])).rows[0].adjusted, true);

  await expectCode(as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2030-02-04', '2030-01-06']), 'invalid');
  await expectCode(as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2030-01-02', '2030-01-31']), 'invalid');
  await expectCode(as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2030-01-06', '2030-02-05']), 'invalid');
  await expectCode(as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2030-01-08', '2030-02-06']), 'period_overlap');
  await expectCode(as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', ['00000000-0000-0000-0000-00000000dead', '2030-01-06', '2030-02-04']), 'not_found');
  await db.query(`delete from shifts where staff_id = $1 and schedule = 'ramadan'`, [F.S2]);
  await db.query(`delete from calendar_periods where hijri_year = 1451`);
});

test('re-applying the generated calendar keeps an admin move and adds no duplicate', async () => {
  const seed = readFileSync(new URL('../seed/calendar.sql', import.meta.url), 'utf8');
  await db.exec(seed);
  const rid = (await db.query(`select id from calendar_periods where kind = 'ramadan' and hijri_year = 1448`)).rows[0].id;
  await as(db, F.ADMIN, 'select admin_set_period($1, $2, $3)', [rid, '2027-02-07', '2027-03-07']);
  await db.exec(seed);
  const rows = (await db.query(`select to_char(starts_on, 'YYYY-MM-DD') s, adjusted from calendar_periods where kind = 'ramadan' and hijri_year = 1448`)).rows;
  assert.deepEqual(rows, [{ s: '2027-02-07', adjusted: true }]);
});

test('cities: Saudi coordinates, unique slugs, and prayer times for a new city', async () => {
  const three = ['2030-01-06', '2030-01-07', '2030-01-08'].map(prayerDay);
  await expectCode(city(F.ADMIN, { slug: 'far-city', ar: 'بعيدة', en: 'Far', lat: 40, lng: 44, prayer: three }), 'invalid');
  await expectCode(city(F.ADMIN, { slug: 'buraydah', ar: 'بريدة ٢', en: 'B2', lat: 26.3, lng: 43.9, prayer: three }), 'duplicate');
  await expectCode(city(F.ADMIN, { slug: 'Bad Slug', ar: 'س', en: 'S', lat: 26.3, lng: 43.9, prayer: three }), 'invalid');
  await expectCode(city(F.ADMIN, { slug: 'no-times', ar: 'بلا أوقات', en: 'No times', lat: 26.3, lng: 43.9 }), 'invalid');
  await expectCode(city(F.ADMIN, { slug: 'no-name', ar: '  ', en: 'X', lat: 26.3, lng: 43.9, prayer: three }), 'name_required');

  const id = (await city(F.ADMIN, { slug: 'al-bukayriyah', ar: 'البكيرية', en: 'Al Bukayriyah', lat: 26.14, lng: 43.66, prayer: three })).rows[0].id;
  assert.equal((await db.query('select count(*)::int n from prayer_times where city_id = $1', [id])).rows[0].n, 3);
  await db.query('update businesses set city_id = $1 where id = $2', [id, F.SALON]);
  const ok = (await db.query('select _prayer_data_ok($1, $2, $3) ok', [F.SALON, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')])).rows[0].ok;
  assert.equal(ok, true);
  await db.query('update businesses set city_id = $1 where id = $2', [F.BURAYDAH, F.SALON]);

  await city(F.ADMIN, { id, slug: 'al-bukayriyah', ar: 'البكيرية الجديدة', en: 'Al Bukayriyah', lat: 26.14, lng: 43.66 });
  assert.equal((await db.query('select name_ar from cities where id = $1', [id])).rows[0].name_ar, 'البكيرية الجديدة');
  await expectCode(city(F.ADMIN, { id, slug: 'al-bukayriyah', ar: 'البكيرية', en: 'A', lat: 26.5, lng: 43.66 }), 'invalid');
});

test('categories: rename only', async () => {
  await as(db, F.ADMIN, `select admin_save_category('spa', ' سبا ومساج ', 'Spa & massage')`);
  assert.equal((await db.query(`select name_ar from categories where slug = 'spa'`)).rows[0].name_ar, 'سبا ومساج');
  await expectCode(as(db, F.ADMIN, `select admin_save_category('nope', 'س', 'S')`), 'not_found');
  await expectCode(as(db, F.ADMIN, `select admin_save_category('spa', '', 'Spa')`), 'name_required');
});
