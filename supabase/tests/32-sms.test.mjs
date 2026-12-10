import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');

// Stand-ins for the live project's pg_net and Vault, so the real _sms_post, _http_response and _secret run:
// net.http_post records each request, net._http_response holds the replies a test sets, vault.decrypted_secrets the keys.
await db.exec(`
  create schema net;
  create table net.fake_posts (id bigserial primary key, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
                                timeout_milliseconds int default 2000) returns bigint language sql as $$
    insert into net.fake_posts (url, body, params, headers, timeout_milliseconds) values ($1, $2, $3, $4, $5) returning id $$;
  create table net._http_response (id bigint primary key, status_code int, content text);
  create schema vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text, created_at timestamptz not null default now());
`);
const FAKE_POST = (await db.query(`select pg_get_functiondef('net.http_post'::regproc) d`)).rows[0].d;
await db.query(`update profiles set phone = '+966512345678' where id = $1`, [F.CUST_M]);

const UNIFONIC = 'https://el.cloud.unifonic.com/rest/SMS/messages';
const KEY = 'test-app-sid-not-real';
// Since 0042 the SMS leaves the service name out, and a date in another year carries the year and the Hijri date.
const TEXT = 'تم تأكيد حجزك لدى Barber، الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص.';

/** An app booking for Customer M (a real-looking number) on 6 January 2030, 09:00 Riyadh; its confirmation SMS is due now. */
async function book(start = `'2030-01-06T09:00:00+03:00'::timestamptz`, phone = '+966512345678') {
  const r = await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer M', $6, 'male', 'app', ${start}, ${start} + interval '30 minutes',
       ${start} + interval '30 minutes', 40, 'confirmed')
     returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, phone]);
  return r.rows[0].id;
}
const sms = async (bookingId) => (await db.query(
  `select * from notifications where booking_id = $1 and channel = 'sms' and kind = 'booking_confirmed'`, [bookingId])).rows[0];
const posts = async () => (await db.query(`select * from net.fake_posts where url = $1 order by id`, [UNIFONIC])).rows;
const reply = async (req, status, body) =>
  db.query('insert into net._http_response (id, status_code, content) values ($1, $2, $3)',
    [req, status, typeof body === 'string' ? body : JSON.stringify(body)]);
const dispatch = () => db.query('select dispatch_notifications()');
const collect = async () => (await db.query('select collect_sms_results() n')).rows[0].n;
const REFUSED = { success: false, message: 'Dest num 966512345678 is too short', errorCode: 'ER-04', data: {} };

beforeEach(async () => {
  await db.exec(`delete from push_messages; delete from notifications; delete from bookings; delete from push_tokens;
    delete from net.fake_posts; delete from net._http_response; delete from vault.decrypted_secrets;`);
  await db.query(`insert into vault.decrypted_secrets (name, decrypted_secret) values ('unifonic_app_sid', $1)`, [KEY]);
});

test('without the Unifonic key, booking SMS is recorded exactly as before and nothing is sent', async () => {
  await db.exec('delete from vault.decrypted_secrets');
  const id = await book();
  await dispatch();
  const r = await sms(id);
  assert.equal(r.status, 'recorded');
  assert.equal(bare(r.body), TEXT);
  assert.ok(r.sent_at);
  assert.equal(r.sms_request, null);
  assert.equal(r.last_error, null);
  assert.deepEqual(await posts(), []);
});

test('without Vault at all (as in these tests before), the key reads as missing', async () => {
  assert.equal((await db.query(`select _secret('unifonic_app_sid') s`)).rows[0].s, KEY);
  await db.exec('alter schema vault rename to vault_away');
  try {
    assert.equal((await db.query(`select _secret('unifonic_app_sid') s`)).rows[0].s, null);
    const id = await book();
    await dispatch();
    assert.equal((await sms(id)).status, 'recorded');
    assert.deepEqual(await posts(), []);
  } finally {
    await db.exec('alter schema vault_away rename to vault');
  }
});

test('with the key, a booking SMS goes to Unifonic as Bookly and waits for the reply', async () => {
  const id = await book();
  await dispatch();
  const sent = await posts();
  assert.equal(sent.length, 1);
  assert.deepEqual({ ...sent[0].params, Body: bare(sent[0].params.Body) }, { AppSid: KEY, SenderID: 'Bookly', Recipient: '966512345678', Body: TEXT, responseType: 'JSON' });
  assert.equal(sent[0].headers.Accept, 'application/json');
  const r = await sms(id);
  assert.equal(r.status, 'sending');
  assert.equal(r.sms_request, Number(sent[0].id));
  assert.equal(bare(r.body), TEXT);

  await dispatch();
  assert.equal((await posts()).length, 1, 'nothing is sent twice');
});

test('the sender name can be changed in Vault', async () => {
  await db.query(`insert into vault.decrypted_secrets (name, decrypted_secret) values ('sms_sender', 'BooklyKSA')`);
  await book();
  await dispatch();
  assert.equal((await posts())[0].params.SenderID, 'BooklyKSA');
});

test('Unifonic accepts: the SMS is sent', async () => {
  const id = await book();
  await dispatch();
  assert.equal(await collect(), 0, 'no reply yet');
  assert.equal((await sms(id)).status, 'sending');
  await reply((await sms(id)).sms_request, 200,
    { success: true, message: '', errorCode: 'ER-00', data: { MessageID: 42000348806924, Status: 'Sent', Recipient: '966512345678' } });
  assert.equal(await collect(), 1);
  const r = await sms(id);
  assert.equal(r.status, 'sent');
  assert.ok(r.sent_at);
  assert.equal(r.last_error, null);
});

test('Unifonic refuses: two retries five minutes apart, then failed with its error code', async () => {
  const id = await book();
  for (let i = 1; i <= 3; i++) {
    await db.query(`update notifications set send_after = now() - interval '1 second' where id = $1`, [(await sms(id)).id]);
    await dispatch();
    await reply((await sms(id)).sms_request, 400, REFUSED);
    await collect();
    const r = await sms(id);
    assert.equal(r.attempts, i);
    assert.equal(r.status, i < 3 ? 'queued' : 'failed');
    assert.equal(r.last_error, 'unifonic:ER-04');
    assert.equal(r.sms_request, null);
    if (i < 3) {
      assert.ok((await db.query(`select $1::timestamptz > now() + interval '4 minutes' ok`, [r.send_after])).rows[0].ok, 'five minutes later');
    }
  }
  assert.equal((await posts()).length, 3);
});

test('no reply for ten minutes, or a server error, is retried', async () => {
  const id = await book();
  await dispatch();
  await reply((await sms(id)).sms_request, 502, '<html>Bad gateway</html>'); // not JSON: as good as no reply
  await collect();
  assert.equal((await sms(id)).status, 'sending');
  await db.query(`update notifications set claimed_at = now() - interval '11 minutes' where id = $1`, [(await sms(id)).id]);
  await collect();
  let r = await sms(id);
  assert.equal(r.status, 'queued');
  assert.equal(r.last_error, 'no_response');

  await db.query(`update notifications set send_after = now() - interval '1 second' where id = $1`, [r.id]);
  await dispatch();
  await reply((await sms(id)).sms_request, 500, { message: 'internal' });
  await collect();
  r = await sms(id);
  assert.equal(r.status, 'queued');
  assert.equal(r.last_error, 'http_500');
});

test('privacy: no number, text or key in last_error, even when Unifonic or pg_net repeats them', async () => {
  const leaks = (s) => ['966512345678', KEY, 'Haircut', 'Dest num'].some((x) => s.includes(x));
  // An error code that is not a code (here, the number itself) is not stored.
  const a = await book();
  await dispatch();
  await reply((await sms(a)).sms_request, 400, { ...REFUSED, errorCode: '966512345678' });
  await collect();
  assert.equal((await sms(a)).last_error, 'http_400');
  // pg_net refusing the request with everything in its message.
  await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language plpgsql as $$
    begin raise exception 'refused % %', url, params::text; end $$;`);
  try {
    const b = await book(`'2030-01-06T10:00:00+03:00'::timestamptz`);
    await dispatch();
    const r = await sms(b);
    assert.equal(r.last_error, 'sms_post_failed');
    assert.equal(leaks(r.last_error), false);
  } finally {
    await db.exec(FAKE_POST);
  }
  const all = (await db.query(`select last_error from notifications where last_error is not null`)).rows.map((x) => x.last_error);
  assert.ok(all.length >= 2);
  for (const e of all) assert.equal(leaks(e), false, e);
});

test('a request pg_net cannot take is tried again in five minutes, three attempts in all', async () => {
  await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language plpgsql as $$
    begin raise exception 'busy'; end $$;`);
  try {
    const id = await book();
    for (let i = 1; i <= 3; i++) {
      await db.query(`update notifications set send_after = now() - interval '1 second' where id = $1`, [(await sms(id)).id]);
      await dispatch();
      const r = await sms(id);
      assert.equal(r.attempts, i);
      assert.equal(r.status, i < 3 ? 'queued' : 'failed');
      assert.equal(r.last_error, 'sms_post_failed');
      assert.equal(bare(r.body), TEXT);
    }
  } finally {
    await db.exec(FAKE_POST);
  }
});

test('messages queued before the key was set are never sent; those after it are', async () => {
  await db.exec('delete from vault.decrypted_secrets');
  const before = await book();
  // The clock can give two quick statements the same time: keep the three moments clearly apart.
  await db.query(`update notifications set created_at = created_at - interval '1 minute' where booking_id = $1`, [before]);
  await db.query(`insert into vault.decrypted_secrets (name, decrypted_secret, created_at) values ('unifonic_app_sid', $1, now() - interval '30 seconds')`, [KEY]);
  const after = await book(`'2030-01-06T10:00:00+03:00'::timestamptz`);
  await dispatch();
  const r = await sms(before);
  assert.equal(r.status, 'skipped');
  assert.equal(r.last_error, 'before_sms_launch');
  assert.equal((await sms(after)).status, 'sending');
  assert.equal((await posts()).length, 1);
  assert.equal((await db.query('select _secret_since($1) s', ['unifonic_app_sid'])).rows[0].s instanceof Date, true);
  assert.equal((await db.query('select _secret_since($1) s', ['no_such_secret'])).rows[0].s, null);
});

test('test numbers (+96650000XXXX) never get a real SMS', async () => {
  for (const phone of ['+966500000101', '+966500000102', '+966500009999']) {
    const id = await book(`'2030-01-06T09:00:00+03:00'::timestamptz`, phone);
    await dispatch();
    const r = await sms(id);
    assert.equal(r.status, 'skipped', phone);
    assert.equal(r.last_error, 'test_number', phone);
    await db.exec('delete from notifications; delete from bookings;');
  }
  assert.deepEqual(await posts(), []);
  const near = await book(`'2030-01-06T09:00:00+03:00'::timestamptz`, '+966500010101'); // just outside the range
  await dispatch();
  assert.equal((await sms(near)).status, 'sending');
});

test('a Vault error other than "not installed" stops the run; the SMS waits for the next minute', async () => {
  await db.exec(`
    alter table vault.decrypted_secrets rename to real_secrets;
    create function vault.busy() returns boolean language plpgsql as $$ begin raise exception 'vault is busy'; end $$;
    create view vault.decrypted_secrets as select * from vault.real_secrets where vault.busy();
  `);
  let id;
  try {
    id = await book();
    await assert.rejects(dispatch(), /vault is busy/);
    const r = await sms(id);
    assert.equal(r.status, 'queued');
    assert.equal(r.attempts, 0);
    assert.equal(r.body, null);
  } finally {
    await db.exec(`drop view vault.decrypted_secrets; drop function vault.busy();
      alter table vault.real_secrets rename to decrypted_secrets;`);
  }
  await dispatch();
  assert.equal((await sms(id)).status, 'sending');
});

test('a number that is not a Saudi mobile is refused before Unifonic', async () => {
  const id = await book();
  await db.query(`update notifications set phone = '+15551234567' where id = $1`, [(await sms(id)).id]);
  await dispatch();
  const r = await sms(id);
  assert.equal(r.status, 'failed');
  assert.equal(r.last_error, 'invalid_phone');
  assert.deepEqual(await posts(), []);
});

test('the dispatch job also collects the SMS replies (where pg_cron exists)', async () => {
  const sql = readFileSync(new URL('../migrations/0035_sms_unifonic.sql', import.meta.url), 'utf8');
  const block = sql.match(/do \$outer\$[\s\S]*?\$outer\$;/)[0];
  await db.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
    insert into cron.job (jobname, schedule, command) values
      ('notify-dispatch', '* * * * *', 'select public.dispatch_notifications(); select public.collect_push_results();'),
      ('notify-agenda', '0 4 * * *', 'select 1;');
    create function cron.unschedule(p_name text) returns boolean language sql as $$
      delete from cron.job where jobname = p_name returning true $$;
    create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command) returning jobid $$;
  `);
  try {
    await db.exec(block);
    const jobs = (await db.query('select jobname, schedule, command from cron.job order by jobname')).rows;
    assert.deepEqual(jobs.map((j) => j.jobname), ['notify-agenda', 'notify-dispatch']);
    const job = jobs.find((j) => j.jobname === 'notify-dispatch');
    assert.equal(job.schedule, '* * * * *');
    assert.equal(job.command,
      'select public.dispatch_notifications(); select public.collect_push_results(); select public.collect_sms_results();');
  } finally {
    await db.exec('drop schema cron cascade');
  }
});

test('privileges: the SMS functions are server-only', async () => {
  for (const sig of ['collect_sms_results()', '_secret(text)', '_secret_since(text)', '_sms_post(text,text)', '_retry_sms(uuid,text)']) {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal((await db.query(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).rows[0].ok,
        false, `${role} ${sig}`);
    }
  }
});
