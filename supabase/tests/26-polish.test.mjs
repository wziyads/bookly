import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
await db.exec(`
  create table fake_requests (id bigserial primary key, url text, body jsonb);
  create or replace function _http_post(p_url text, p_body jsonb) returns bigint language sql as $$
    insert into fake_requests (url, body) values (p_url, p_body) returning id $$;
`);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);

async function book(start, { forSelf = true, phone = '+966500000044' } = {}) {
  const r = await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price)
     values ($1, $2, $3, $4, $5, $6, 'Guest', $7, 'male', 'app', ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40)
     returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, forSelf, phone]);
  return r.rows[0].id;
}
const kindsOf = async (id) => (await db.query(`select distinct kind::text k from notifications where booking_id = $1 order by 1`, [id])).rows.map((r) => r.k);

beforeEach(async () => {
  await db.exec(`delete from push_messages; delete from notifications; delete from bookings; delete from fake_requests;`);
  await db.query(`update profiles set full_name = 'Customer M' where id = $1`, [F.CUST_M]);
});

test('no 24-hour reminder right after booking: only bookings more than 30 hours ahead get one', async () => {
  assert.ok(!(await kindsOf(await book(`now() + interval '25 hours'`))).includes('reminder_24h'));
  assert.ok((await kindsOf(await book(`now() + interval '31 hours'`))).includes('reminder_24h'));
});

test('a daily agenda delivered on another day is skipped', async () => {
  const id = (await db.query(`insert into notifications (kind, channel, user_id, business_id, data)
    values ('daily_agenda', 'push', $1, $2, jsonb_build_object('day', ((now() at time zone 'Asia/Riyadh')::date - 1)::text, 'count', 3)) returning id`,
  [F.OWNER, F.BARBER])).rows[0].id;
  await db.query('select dispatch_notifications()');
  assert.deepEqual((await db.query('select status, last_error from notifications where id = $1', [id])).rows[0], { status: 'skipped', last_error: 'not_current' });
});

test("a guest SMS carries only the letters of the booker's name, at most 30 of them", async () => {
  await db.query(`update profiles set full_name = 'Win a prize http://evil.example 0500000000' where id = $1`, [F.CUST_M]);
  const a = await book(`'2030-01-06T09:00:00+03:00'::timestamptz`, { forSelf: false, phone: '+966500000077' });
  await db.query('select dispatch_notifications()');
  const body = async (id) => bare((await db.query(`select body from notifications where booking_id = $1 and kind = 'guest_booked'`, [id])).rows[0].body);
  // the SMS leaves the service name out, and 2030 carries its year and Hijri date (0042)
  assert.equal(await body(a), 'حجز لك Win a prize httpevilexample موعدًا لدى Barber، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص.');

  await db.query(`update profiles set full_name = '0500000000' where id = $1`, [F.CUST_M]);
  const b = await book(`'2030-01-06T10:00:00+03:00'::timestamptz`, { forSelf: false, phone: '+966500000078' });
  await db.query('select dispatch_notifications()');
  assert.equal(await body(b), 'حُجز لك موعد لدى Barber، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ١٠:٠٠ ص.');

  await db.query(`update profiles set full_name = $2 where id = $1`, [F.CUST_M, 'عبدالرحمن بن عبدالعزيز بن عبدالله آل سعود الكبير']);
  const c = await book(`'2030-01-06T11:00:00+03:00'::timestamptz`, { forSelf: false, phone: '+966500000079' });
  await db.query('select dispatch_notifications()');
  const name = (await body(c)).replace(/^حجز لك /, '').replace(/ موعدًا .*$/, '');
  assert.ok([...name].length <= 30, name);
});

test('clean-up removes old finished rows only', async () => {
  const ins = async (status, days) => (await db.query(`insert into notifications (kind, channel, user_id, status, created_at)
    values ('business_approved', 'push', $1, $2, now() - make_interval(days => $3)) returning id`, [F.OWNER, status, days])).rows[0].id;
  const oldSent = await ins('sent', 100);
  const oldQueued = await ins('queued', 100);
  const recent = await ins('sent', 10);
  assert.equal((await db.query('select cleanup_notifications() n')).rows[0].n, 1);
  const left = (await db.query('select id from notifications')).rows.map((r) => r.id);
  assert.ok(!left.includes(oldSent));
  assert.ok(left.includes(oldQueued) && left.includes(recent));
  await assert.rejects(as(db, F.CUST_M, 'select cleanup_notifications()'));
});

test('indexes for the row-level-security checks exist', async () => {
  const names = (await db.query(`select indexname from pg_indexes where schemaname = 'public'`)).rows.map((r) => r.indexname);
  for (const n of ['staff_business_idx', 'staff_profile_idx', 'staff_phone_idx', 'services_business_idx', 'businesses_owner_idx', 'businesses_status_city_idx']) {
    assert.ok(names.includes(n), n);
  }
});
