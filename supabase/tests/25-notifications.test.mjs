import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');

// Fakes for the two HTTP wrappers: requests are recorded, replies are set per test.
await db.exec(`
  create table fake_requests (id bigserial primary key, url text, body jsonb);
  create table fake_responses (id bigint primary key, status_code int, body jsonb);
  create or replace function _http_post(p_url text, p_body jsonb) returns bigint language sql as $$
    insert into fake_requests (url, body) values (p_url, p_body) returning id $$;
  create or replace function _http_response(p_id bigint) returns table (status_code int, body jsonb) language sql as $$
    select status_code, body from fake_responses where id = p_id $$;
`);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);

const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

/** Inserts an app booking straight into the table (the triggers are what is under test). */
async function book({ start, source = 'app', forSelf = true, phone = '+966500000044', name = 'Customer M', status = 'confirmed' }) {
  const r = await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', $9, ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40, $10)
     returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, source === 'app' ? F.CUST_M : null, forSelf, name, phone, source, status]);
  return r.rows[0].id;
}
const queued = async (bookingId) => (await db.query(
  `select kind::text, channel, user_id, phone, send_after, status from notifications where booking_id = $1 order by kind, channel, user_id`, [bookingId])).rows;
const kinds = (rows) => rows.map((r) => `${r.kind}:${r.channel}`).sort();
const row = async (id) => (await db.query('select * from notifications where id = $1', [id])).rows[0];

beforeEach(async () => {
  await db.exec(`delete from push_messages; delete from notifications; delete from bookings; delete from push_tokens;
    delete from fake_requests; delete from fake_responses;`);
  await db.query('update staff set profile_id = null where id = $1', [F.S1]);
  await db.query(`update profiles set locale = 'ar' where id = $1`, [F.CUST_M]);
});

test('a customer booking queues the confirmation, both reminders and the business push', async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  const rows = await queued(id);
  assert.deepEqual(kinds(rows), [
    'booking_confirmed:push', 'booking_confirmed:sms', 'new_booking:push', 'new_booking:push',
    'reminder_24h:push', 'reminder_24h:sms', 'reminder_2h:push', 'reminder_2h:sms',
  ]);
  const at = (k) => rows.find((r) => r.kind === k).send_after.toISOString();
  assert.equal(at('reminder_24h'), '2030-01-05T06:00:00.000Z');
  assert.equal(at('reminder_2h'), '2030-01-06T04:00:00.000Z');
  assert.deepEqual(rows.filter((r) => r.kind === 'new_booking').map((r) => r.user_id).sort(), [F.OWNER, F.STAFF_USER].sort());
  assert.equal(rows.find((r) => r.kind === 'booking_confirmed' && r.channel === 'sms').phone, '+966500000044');
});

test('the owner who is also the staff member gets one business push', async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.OWNER, F.S1]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  assert.equal((await queued(id)).filter((r) => r.kind === 'new_booking').length, 1);
});

test('no reminder in the past, and walk-ins queue nothing', async () => {
  const soon = await book({ start: `now() + interval '90 minutes'` });
  assert.ok(!(await queued(soon)).some((r) => r.kind.startsWith('reminder')));
  const later = await book({ start: `now() + interval '5 hours'` });
  assert.deepEqual(kinds((await queued(later)).filter((r) => r.kind.startsWith('reminder'))), ['reminder_2h:push', 'reminder_2h:sms']);
  const walkIn = await book({ start: `now() + interval '3 days'`, source: 'walk_in' });
  assert.deepEqual(await queued(walkIn), []);
});

test('a guest booked by someone else gets SMS; the booker gets the push', async () => {
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz`, forSelf: false, phone: '+966500000077', name: 'ضيف' });
  const rows = await queued(id);
  assert.deepEqual(rows.filter((r) => r.channel === 'sms').map((r) => `${r.kind}:${r.phone}:${r.user_id}`).sort(),
    ['guest_booked:+966500000077:null', 'reminder_24h:+966500000077:null', 'reminder_2h:+966500000077:null']);
  assert.ok(rows.some((r) => r.kind === 'booking_confirmed' && r.channel === 'push' && r.user_id === F.CUST_M));
  assert.ok(!rows.some((r) => r.kind === 'booking_confirmed' && r.channel === 'sms'));
});

test('cancellations: by the business tells the customer, by the customer tells the business', async () => {
  const a = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update bookings set status = 'cancelled_by_business' where id = $1`, [a]);
  assert.deepEqual(kinds((await queued(a)).filter((r) => r.kind === 'cancelled_by_business')), ['cancelled_by_business:push', 'cancelled_by_business:sms']);
  const b = await book({ start: `'2030-01-06T10:00:00+03:00'::timestamptz` });
  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [b]);
  assert.deepEqual((await queued(b)).filter((r) => r.kind === 'cancelled_by_customer').map((r) => r.user_id), [F.OWNER]);
});

test('dispatch: one Expo request, one message per token, Arabic or English text; SMS is recorded', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios'), ($3, $2, 'android')`, [TOKEN_A, F.CUST_M, TOKEN_B]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and kind <> 'booking_confirmed'`, [id]);
  await db.query('select dispatch_notifications()');
  const reqs = (await db.query('select url, body from fake_requests')).rows;
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.deepEqual(reqs[0].body.map((m) => m.to).sort(), [TOKEN_A, TOKEN_B].sort());
  // 2030 is not this year: the date carries the year and, in Arabic, the Hijri date (0042)
  assert.equal(bare(reqs[0].body[0].body), 'تم تأكيد حجزك: Haircut لدى Barber، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص.');
  assert.equal(reqs[0].body[0].title, 'تم تأكيد حجزك');
  assert.deepEqual(reqs[0].body[0].data, { open: `/booking/${id}` });
  const sms = (await db.query(`select status, body from notifications where booking_id = $1 and channel = 'sms' and kind = 'booking_confirmed'`, [id])).rows[0];
  // the SMS leaves the service name out (0042)
  assert.deepEqual({ ...sms, body: bare(sms.body) }, { status: 'recorded', body: 'تم تأكيد حجزك لدى Barber، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص.' });

  await db.query('select dispatch_notifications()');
  assert.equal((await db.query('select count(*)::int n from fake_requests')).rows[0].n, 1, 'nothing is sent twice');

  await db.query(`update profiles set locale = 'en' where id = $1`, [F.CUST_M]);
  const en = await book({ start: `'2030-01-06T10:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and not (kind = 'booking_confirmed' and channel = 'push')`, [en]);
  await db.query('select dispatch_notifications()');
  const last = (await db.query('select body from fake_requests order by id desc limit 1')).rows[0].body;
  assert.equal(last[0].body, 'Booking confirmed: Haircut at Barber, Sunday 6 January 2030 10:00 AM.');
});

test('a push to someone with no device is skipped; a reminder for a cancelled booking is skipped', async () => {
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query('select dispatch_notifications()');
  const push = (await db.query(`select status, last_error from notifications where booking_id = $1 and kind = 'booking_confirmed' and channel = 'push'`, [id])).rows[0];
  assert.deepEqual(push, { status: 'skipped', last_error: 'no_token' });

  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [id]);
  await db.query(`update notifications set send_after = now() - interval '1 minute' where booking_id = $1 and kind = 'reminder_2h'`, [id]);
  await db.query('select dispatch_notifications()');
  assert.deepEqual((await db.query(`select distinct status from notifications where booking_id = $1 and kind = 'reminder_2h'`, [id])).rows, [{ status: 'skipped' }]);
});

test('Expo replies: ok is sent, a dead token is removed, a server error retries three times', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.CUST_M]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and not (kind = 'booking_confirmed' and channel = 'push')`, [id]);
  const confirmation = (await db.query(`select id from notifications where booking_id = $1 and kind = 'booking_confirmed' and channel = 'push'`, [id])).rows[0].id;
  const reply = async (status, body) => {
    const req = (await row(confirmation)).push_request;
    await db.query('insert into fake_responses (id, status_code, body) values ($1, $2, $3)', [req, status, JSON.stringify(body)]);
  };

  await db.query('select dispatch_notifications()');
  await reply(200, { data: [{ status: 'ok', id: 'ticket-1' }] });
  await db.query('select collect_push_results()');
  assert.equal((await row(confirmation)).status, 'sent');

  await db.query(`update notifications set status = 'queued', push_request = null, attempts = 0 where id = $1`, [confirmation]);
  await db.query('select dispatch_notifications()');
  await reply(200, { data: [{ status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }] });
  await db.query('select collect_push_results()');
  assert.equal((await row(confirmation)).status, 'failed');
  assert.equal((await db.query('select count(*)::int n from push_tokens')).rows[0].n, 0);

  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.CUST_M]);
  await db.query(`update notifications set status = 'queued', push_request = null, attempts = 0 where id = $1`, [confirmation]);
  for (let i = 1; i <= 3; i++) {
    await db.query(`update notifications set send_after = now() - interval '1 second' where id = $1`, [confirmation]);
    await db.query('select dispatch_notifications()');
    await reply(500, { errors: [{ code: 'INTERNAL' }] });
    await db.query('select collect_push_results()');
    const r = await row(confirmation);
    assert.equal(r.attempts, i);
    assert.equal(r.status, i < 3 ? 'queued' : 'failed');
  }
});

test('the time words: today, tomorrow, a weekday, then the date; Arabic and English', async () => {
  const when = async (at, locale) => (await db.query(`select _notif_when($1::timestamptz, $2, '2026-11-22T06:00:00Z') w`, [at, locale])).rows[0].w;
  assert.equal(await when('2026-11-22T13:00:00Z', 'ar'), 'اليوم ٤:٠٠ م');
  assert.equal(await when('2026-11-23T07:00:00Z', 'ar'), 'غدًا ١٠:٠٠ ص');
  assert.equal(await when('2026-11-26T06:00:00Z', 'ar'), 'الخميس ٩:٠٠ ص');
  assert.equal(await when('2026-12-06T06:00:00Z', 'ar'), 'الأحد ٦ ديسمبر ٩:٠٠ ص');
  assert.equal(await when('2026-11-30T06:00:00Z', 'ar'), 'الاثنين ٣٠ نوفمبر ٩:٠٠ ص');
  assert.equal(await when('2026-11-22T21:30:00Z', 'ar'), 'غدًا ١٢:٣٠ ص');
  assert.equal(await when('2026-11-22T13:00:00Z', 'en'), 'Today 4:00 PM');
  assert.equal(await when('2026-11-23T07:00:00Z', 'en'), 'Tomorrow 10:00 AM');
  assert.equal(await when('2026-11-26T06:00:00Z', 'en'), 'Thursday 9:00 AM');
  assert.equal(await when('2026-12-06T06:00:00Z', 'en'), 'Sunday 6 December 9:00 AM');
});

test("an admin's decision is pushed to the owner, with the reason", async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.OWNER2]);
  await as(db, F.ADMIN, `select admin_set_business_status($1, 'rejected', 'السجل التجاري غير صحيح')`, [F.PENDING_BIZ]);
  const n = (await db.query(`select kind::text, user_id from notifications where business_id = $1`, [F.PENDING_BIZ])).rows;
  assert.deepEqual(n, [{ kind: 'business_rejected', user_id: F.OWNER2 }]);
  await db.query('select dispatch_notifications()');
  const msg = (await db.query('select body from fake_requests order by id desc limit 1')).rows[0].body[0];
  assert.equal(bare(msg.body), 'لم يتم اعتماد Pending. السبب: السجل التجاري غير صحيح');
  assert.deepEqual(msg.data, { open: '/profile' });
  await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
});

test('the daily agenda: one push per person with bookings that day, once', async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await book({ start: `'2030-01-06T10:00:00+03:00'::timestamptz` });
  assert.equal((await db.query(`select enqueue_daily_agenda('2030-01-06') n`)).rows[0].n, 2);
  assert.equal((await db.query(`select enqueue_daily_agenda('2030-01-06') n`)).rows[0].n, 0);
  const rows = (await db.query(`select user_id, data from notifications where kind = 'daily_agenda' order by user_id`)).rows;
  assert.deepEqual(rows.map((r) => [r.user_id, r.data.count]).sort(), [[F.OWNER, 2], [F.STAFF_USER, 2]].sort());
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.OWNER]);
  await db.query(`update notifications set status = 'skipped' where kind <> 'daily_agenda'`);
  // The job sends the agenda on its own day (Plan 5 skips a late one).
  await db.query(`update notifications set data = data || jsonb_build_object('day', ((now() at time zone 'Asia/Riyadh')::date)::text) where kind = 'daily_agenda'`);
  await db.query('select dispatch_notifications()');
  const msg = (await db.query('select body from fake_requests order by id desc limit 1')).rows[0].body[0];
  assert.equal(bare(msg.body), 'لديك موعدان اليوم في Barber.');
});

test('privacy: nobody reads notifications or tokens; tokens belong to whoever registered them last', async () => {
  await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  for (const uid of [F.CUST_M, F.OWNER, null]) {
    for (const table of ['notifications', 'push_tokens', 'push_messages']) {
      await assert.rejects(as(db, uid, `select * from ${table}`), /permission denied/);
    }
  }
  await expectVisitorRefused(as(db, null, 'select register_push_token($1, $2)', [TOKEN_A, 'ios']));
  await expectCode(as(db, F.CUST_M, 'select register_push_token($1, $2)', ['not-a-token', 'ios']), 'invalid');
  await expectCode(as(db, F.CUST_M, 'select register_push_token($1, $2)', [TOKEN_A, 'windows']), 'invalid');
  await as(db, F.CUST_M, 'select register_push_token($1, $2)', [TOKEN_A, 'ios']);
  await as(db, F.CUST_F, 'select register_push_token($1, $2)', [TOKEN_A, 'android']);
  assert.deepEqual((await db.query('select user_id, platform from push_tokens')).rows, [{ user_id: F.CUST_F, platform: 'android' }]);
  await as(db, F.CUST_M, 'select unregister_push_token($1)', [TOKEN_A]);
  assert.equal((await db.query('select count(*)::int n from push_tokens')).rows[0].n, 1);
  await as(db, F.CUST_F, 'select unregister_push_token($1)', [TOKEN_A]);
  assert.equal((await db.query('select count(*)::int n from push_tokens')).rows[0].n, 0);
  for (const fn of ['dispatch_notifications()', 'collect_push_results()', `enqueue_daily_agenda('2030-01-06')`]) {
    await assert.rejects(as(db, F.CUST_M, `select ${fn}`));
  }
});

test('the job schedule migration is there, and does nothing where pg_cron is missing (these tests)', async () => {
  const { migrationFiles } = await import('./helpers.mjs');
  assert.ok(migrationFiles().includes('0028_notification_jobs.sql'));
  assert.equal((await db.query(`select count(*)::int n from pg_namespace where nspname = 'cron'`)).rows[0].n, 0);
});

test('business pushes carry the business, so the app can open business mode', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.OWNER]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and kind <> 'new_booking'`, [id]);
  await db.query('select dispatch_notifications()');
  const msg = (await db.query('select body from fake_requests order by id desc limit 1')).rows[0].body[0];
  assert.deepEqual(msg.data, { open: `/biz/booking/${id}`, business: F.BARBER });
  assert.equal(bare(msg.body), 'Customer M: Haircut، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص.');
});

test('each notification is its own Expo request; one Expo refuses fails only itself', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios'), ($3, $4, 'ios')`, [TOKEN_A, F.CUST_M, TOKEN_B, F.OWNER]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and not (channel = 'push' and kind in ('booking_confirmed', 'new_booking'))`, [id]);
  await db.query('select dispatch_notifications()');
  assert.equal((await db.query('select count(*)::int n from fake_requests')).rows[0].n, 2);
  const byKind = async (k) => (await db.query(`select * from notifications where booking_id = $1 and kind = $2 and channel = 'push'`, [id, k])).rows[0];
  const c = await byKind('booking_confirmed');
  const nb = await byKind('new_booking');
  await db.query('insert into fake_responses (id, status_code, body) values ($1, 400, $2)',
    [c.push_request, JSON.stringify({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: 'mixed projects' }] })]);
  await db.query('insert into fake_responses (id, status_code, body) values ($1, 200, $2)', [nb.push_request, JSON.stringify({ data: [{ status: 'ok' }] })]);
  await db.query('select collect_push_results()');
  assert.equal((await byKind('booking_confirmed')).status, 'failed');
  assert.equal((await byKind('new_booking')).status, 'sent');
  assert.deepEqual((await db.query('select user_id from push_tokens')).rows, [{ user_id: F.OWNER }]);
});

test('a reply without tickets is retried, not failed', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.CUST_M]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and not (kind = 'booking_confirmed' and channel = 'push')`, [id]);
  await db.query('select dispatch_notifications()');
  const n = (await db.query(`select * from notifications where booking_id = $1 and kind = 'booking_confirmed' and channel = 'push'`, [id])).rows[0];
  await db.query('insert into fake_responses (id, status_code, body) values ($1, 200, $2)', [n.push_request, JSON.stringify({ unexpected: true })]);
  await db.query('select collect_push_results()');
  assert.equal((await row(n.id)).status, 'queued');
});

test('one broken row fails alone; the rest are still sent', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN_A, F.OWNER]);
  const bad = (await db.query(`insert into notifications (kind, channel, user_id, business_id, data) values ('daily_agenda', 'push', $1, $2, jsonb_build_object('day', ((now() at time zone 'Asia/Riyadh')::date)::text, 'count', 'x')) returning id`,
    [F.OWNER, F.BARBER])).rows[0].id;
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and kind <> 'booking_confirmed'`, [id]);
  await db.query('select dispatch_notifications()');
  assert.equal((await row(bad)).status, 'failed');
  assert.deepEqual((await db.query(`select distinct status from notifications where booking_id = $1 and kind = 'booking_confirmed'`, [id])).rows.map((r) => r.status).sort(),
    ['recorded', 'skipped']);
});

test('a failure while queueing never blocks the booking or the admin decision', async () => {
  const original = (await db.query(`select pg_get_functiondef('_queue'::regproc) d`)).rows[0].d;
  await db.exec(`create or replace function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
    p_business uuid, p_after timestamptz, p_data jsonb default '{}') returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
  try {
    const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
    assert.ok(id);
    await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [id]);
    await as(db, F.ADMIN, `select admin_set_business_status($1, 'approved')`, [F.PENDING_BIZ]);
    assert.equal((await db.query('select status from businesses where id = $1', [F.PENDING_BIZ])).rows[0].status, 'approved');
  } finally {
    await db.exec(original);
    await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
  }
});

test('Arabic texts read right for any business name', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios'), ($3, $4, 'ios')`, [TOKEN_A, F.CUST_M, TOKEN_B, F.OWNER2]);
  const id = await book({ start: `'2030-01-06T09:00:00+03:00'::timestamptz` });
  await db.query(`update bookings set status = 'cancelled_by_business' where id = $1`, [id]);
  await db.query(`update notifications set status = 'skipped' where booking_id = $1 and not (kind = 'cancelled_by_business' and channel = 'push')`, [id]);
  await as(db, F.ADMIN, `select admin_set_business_status($1, 'approved')`, [F.PENDING_BIZ]);
  await db.query('select dispatch_notifications()');
  const bodies = (await db.query('select body from fake_requests order by id')).rows.map((r) => bare(r.body[0].body));
  assert.ok(bodies.includes('أُلغي حجزك لدى Barber الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص (Haircut). نعتذر عن ذلك.'), bodies.join(' | '));
  assert.ok(bodies.includes('تم اعتماد Pending، ويمكن للعملاء الآن الحجز لديك.'), bodies.join(' | '));
  await db.query(`update businesses set status = 'pending', status_note = '' where id = $1`, [F.PENDING_BIZ]);
});

test('a person keeps at most ten devices; signed out, a device can still remove its own token', async () => {
  for (let i = 0; i < 12; i++) {
    await as(db, F.CUST_M, 'select register_push_token($1, $2)', [`ExponentPushToken[device-${String(i).padStart(4, '0')}]`, 'ios']);
  }
  const left = (await db.query('select token from push_tokens where user_id = $1 order by token', [F.CUST_M])).rows.map((r) => r.token);
  assert.equal(left.length, 10);
  assert.ok(left.includes('ExponentPushToken[device-0011]'));
  assert.ok(!left.includes('ExponentPushToken[device-0000]'));
  await as(db, null, 'select unregister_push_token($1)', ['ExponentPushToken[device-0011]']);
  assert.ok(!(await db.query('select token from push_tokens')).rows.some((r) => r.token === 'ExponentPushToken[device-0011]'));
});
