import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 16 (0040): the storage_cleanup queue is drained by the Edge Function storage-cleanup, which a cron job calls
// every 15 minutes through pg_net with the Vault secret storage_cleanup_secret in the header x-cleanup-secret.
// Stand-ins for the live project's pg_net and Vault (as in 32-sms), so the real _cleanup_post and _secret run.
const db = await makeDb();
const F = await seedFixture(db);
await db.exec(`
  create schema net;
  create table net.fake_posts (id bigserial primary key, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
                                timeout_milliseconds int default 2000) returns bigint language sql as $$
    insert into net.fake_posts (url, body, params, headers, timeout_milliseconds) values ($1, $2, $3, $4, $5) returning id $$;
  create schema vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text, created_at timestamptz not null default now());
`);
const FAKE_POST = (await db.query(`select pg_get_functiondef('net.http_post'::regproc) d`)).rows[0].d;

const SECRET = 'test-cleanup-secret-not-real-0123456789abcdef';
const PROJECT = 'https://abcdefghijklmnop.supabase.co';
const FUNCTION_URL = `${PROJECT}/functions/v1/storage-cleanup`;
const PHOTO = 'business/11111111-1111-1111-1111-111111111111/m1abc-x1y2z3.jpg';
const PET = '00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000099.jpg';

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const posts = async () => (await db.query('select * from net.fake_posts order by id')).rows;
const queue = async () => (await db.query('select bucket, path, attempts, last_error from storage_cleanup order by path')).rows;
const post = async () => (await one('select _cleanup_post() id')).id;
const setSecret = (name, value) =>
  db.query('insert into vault.decrypted_secrets (name, decrypted_secret) values ($1, $2) on conflict (name) do update set decrypted_secret = $2', [name, value]);
const violates = (p, what) => assert.rejects(p, e => e.message.includes(what));

beforeEach(async () => {
  await db.exec('delete from storage_cleanup; delete from net.fake_posts; delete from vault.decrypted_secrets;');
  await setSecret('storage_cleanup_secret', SECRET);
  await setSecret('project_url', PROJECT);
  // Queued the two ways the existing writers do: a photo path alone (0030), a pet photo with its bucket (0037).
  await db.query('insert into storage_cleanup (path) values ($1)', [PHOTO]);
  await db.query(`insert into storage_cleanup (bucket, path) values ('pets', $1)`, [PET]);
});

// ---------------------------------------------------------------- the queue
test('rows queued the existing ways start with no attempts and no error', async () => {
  assert.deepEqual(await queue(), [
    { bucket: 'pets', path: PET, attempts: 0, last_error: null },
    { bucket: 'photos', path: PHOTO, attempts: 0, last_error: null },
  ]);
  assert.ok((await one('select queued_at from storage_cleanup where path = $1', [PHOTO])).queued_at instanceof Date,
    'queued_at (0030) is when the row was created');
});

test('last_error holds a short code only: never a path, a message or anything long', async () => {
  for (const ok of ['storage:InvalidKey', 'storage:http_500', 'storage:unreachable', 'storage:bad_reply']) {
    await db.query('update storage_cleanup set last_error = $1 where path = $2', [ok, PHOTO]);
  }
  for (const bad of [PHOTO, 'business/x', 'm1abc-x1y2z3.jpg', 'Invalid key: x', 'storage error', 'x'.repeat(65), '']) {
    await violates(db.query('update storage_cleanup set last_error = $1 where path = $2', [bad, PHOTO]), 'check constraint');
  }
  await violates(db.query('update storage_cleanup set attempts = -1 where path = $1', [PHOTO]), 'check constraint');
});

// ---------------------------------------------------------------- calling the function
test('with the secret and the project URL, one request goes to storage-cleanup with the secret in its header', async () => {
  const id = await post();
  const sent = await posts();
  assert.equal(sent.length, 1);
  assert.equal(Number(id), Number(sent[0].id), 'returns the pg_net request id');
  assert.equal(sent[0].url, FUNCTION_URL);
  assert.deepEqual(sent[0].headers, { 'Content-Type': 'application/json', 'x-cleanup-secret': SECRET });
  assert.deepEqual(sent[0].body, {});
  assert.equal(sent[0].timeout_milliseconds, 30000);
  assert.equal(sent[0].params === null || Object.keys(sent[0].params).length === 0, true);
});

test('the database removes nothing itself: the queue is untouched until the function confirms', async () => {
  const before = await queue();
  await post();
  assert.deepEqual(await queue(), before);
});

test('the request carries no file path or person data', async () => {
  await post();
  const text = JSON.stringify(await posts());
  for (const leak of [PHOTO, PET, 'business/', '00000000-0000-0000-0000-000000000004']) {
    assert.equal(text.includes(leak), false, leak);
  }
});

test('a project URL with a trailing slash still reaches the function', async () => {
  await setSecret('project_url', `${PROJECT}/`);
  await post();
  assert.equal((await posts())[0].url, FUNCTION_URL);
});

test('without the secret, nothing is sent and the queue is kept', async () => {
  const before = await queue();
  for (const value of [null, '']) {
    await db.exec(`delete from vault.decrypted_secrets where name = 'storage_cleanup_secret'`);
    if (value !== null) await setSecret('storage_cleanup_secret', value);
    assert.equal(await post(), null);
  }
  assert.deepEqual(await posts(), []);
  assert.deepEqual(await queue(), before);
});

test('without Vault at all, nothing is sent', async () => {
  await db.exec('alter schema vault rename to vault_away');
  try {
    assert.equal(await post(), null);
    assert.deepEqual(await posts(), []);
  } finally {
    await db.exec('alter schema vault_away rename to vault');
  }
});

test('without the project URL, or with one that is not a web address, nothing is sent', async () => {
  await db.exec(`delete from vault.decrypted_secrets where name = 'project_url'`);
  assert.equal(await post(), null);
  for (const bad of ['abcdefghijklmnop.supabase.co', 'ftp://abcdefghijklmnop.supabase.co', 'https://', 'https://a b.co',
    `${PROJECT}/rest/v1`, `${PROJECT}?x=1`]) {
    await setSecret('project_url', bad);
    assert.equal(await post(), null, bad);
  }
  assert.deepEqual(await posts(), []);
});

test('the project URL: https with a plain host; http only for a local address', async () => {
  const url = async (v) => { await setSecret('project_url', v); return (await one('select _project_url() u')).u; };
  for (const [given, want] of [
    [PROJECT, PROJECT], [`${PROJECT}/`, PROJECT], [` ${PROJECT}\n`, PROJECT], ['https://abc.supabase.co:443', 'https://abc.supabase.co:443'],
    ['http://localhost:54321', 'http://localhost:54321'], ['http://127.0.0.1:54321', 'http://127.0.0.1:54321'],
    ['http://kong.localhost', 'http://kong.localhost'], ['http://localhost', 'http://localhost'],
  ]) assert.equal(await url(given), want, given);
  for (const bad of [
    'http://abcdefghijklmnop.supabase.co', 'http://localhost.evil.com', 'http://127.0.0.1.evil.com', 'http://evil.com#localhost',
    'https://user@abcdefghijklmnop.supabase.co', 'https://user:pw@abcdefghijklmnop.supabase.co', 'https://evil.com\\@abc.supabase.co',
    `${PROJECT}/rest/v1`, `${PROJECT}/functions/v1/x`, `${PROJECT}?x=1`, `${PROJECT}#x`, 'https://', 'https://:443',
    'https://a b.co', 'https://.supabase.co', 'https://abc..supabase.co', 'https://abc.supabase.co:', 'HTTPS://abc.supabase.co',
    'abcdefghijklmnop.supabase.co', 'ftp://abcdefghijklmnop.supabase.co', '',
  ]) assert.equal(await url(bad), null, bad);
});

test('nothing is sent when the queue is empty or every row has used its five attempts', async () => {
  await db.exec('update storage_cleanup set attempts = 5');
  assert.equal(await post(), null);
  await db.exec('delete from storage_cleanup');
  assert.equal(await post(), null);
  assert.deepEqual(await posts(), []);
  await db.query(`insert into storage_cleanup (path, attempts) values ($1, 4)`, [PHOTO]);
  assert.notEqual(await post(), null, 'a row on its fourth failed attempt is tried a fifth time');
  assert.equal((await posts()).length, 1);
});

test('pg_net refusing the request is reported without the secret', async () => {
  await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language plpgsql as $$
    begin raise exception 'refused % %', url, headers::text; end $$;`);
  try {
    await assert.rejects(post(), e => e.message.includes('APP:cleanup_post_failed') && !e.message.includes(SECRET));
  } finally {
    await db.exec(FAKE_POST);
  }
  assert.equal((await queue()).length, 2);
});

// ---------------------------------------------------------------- settling rows (the function, as service_role)
const ODD = 'business/11111111-1111-1111-1111-111111111111/a"b,c(d)\\e f.jpg';
const NEAR = 'business/11111111-1111-1111-1111-111111111111/a"b';
const settle = async (bucket, done, failed = []) =>
  (await one('select _cleanup_settle($1, $2::text[], $3::jsonb) n', [bucket, done, JSON.stringify(failed)])).n;
const rowOf = (path) => one('select bucket, attempts, last_error from storage_cleanup where path = $1', [path]);

test('service_role may read, update and delete the queue and settle it (not left to default grants)', async () => {
  for (const priv of ['select', 'update', 'delete']) {
    assert.equal((await one(`select has_table_privilege('service_role', 'storage_cleanup', $1) ok`, [priv])).ok, true, priv);
  }
  assert.equal((await one(`select has_function_privilege('service_role', '_cleanup_settle(text,text[],jsonb)', 'execute') ok`)).ok, true);
});

test('settling deletes the rows done and marks the failed ones, matched exactly by bucket and path', async () => {
  await db.query('insert into storage_cleanup (path) values ($1), ($2)', [ODD, NEAR]);
  await db.query(`insert into storage_cleanup (bucket, path, attempts) values ('pets', 'p/1.jpg', 2), ('pets', 'p/2.jpg', 2)`);
  assert.equal(await settle('photos', [ODD]), 1);
  assert.equal(await rowOf(ODD), undefined, 'a path with ", comma, brackets, backslash and space is matched as it is');
  assert.deepEqual(await rowOf(NEAR), { bucket: 'photos', attempts: 0, last_error: null }, 'a path that only starts the same stays');
  assert.equal(await settle('pets', [PHOTO]), 0, 'the bucket must match too');
  assert.ok(await rowOf(PHOTO));

  assert.equal(await settle('pets', [PET], [
    { path: 'p/1.jpg', code: 'storage:InvalidKey', attempt: true },
    { path: 'p/2.jpg', code: 'storage:http_503', attempt: false },
  ]), 3);
  assert.equal(await rowOf(PET), undefined);
  assert.deepEqual(await rowOf('p/1.jpg'), { bucket: 'pets', attempts: 3, last_error: 'storage:InvalidKey' });
  assert.deepEqual(await rowOf('p/2.jpg'), { bucket: 'pets', attempts: 2, last_error: 'storage:http_503' }, 'an outage keeps its attempts');
  assert.equal(await settle('photos', [NEAR], [{ path: ODD, code: 'storage:InvalidKey', attempt: true }]), 1, 'a row already gone is skipped');
  assert.equal(await settle('photos', [], []), 0);
});

test('settling is all or nothing: a code that could hold a path is refused and nothing changes', async () => {
  await db.query('insert into storage_cleanup (path) values ($1)', [NEAR]);
  await assert.rejects(settle('photos', [NEAR], [{ path: PHOTO, code: `storage:${PHOTO}`, attempt: true }]), /check constraint/);
  assert.deepEqual(await rowOf(PHOTO), { bucket: 'photos', attempts: 0, last_error: null });
  assert.deepEqual(await rowOf(NEAR), { bucket: 'photos', attempts: 0, last_error: null }, 'the delete in the same call is undone');
});

// ---------------------------------------------------------------- business photo paths
test('a new business photo row needs the three-part path business/<business>/<file>', async () => {
  const add = (path) => as(db, F.OWNER, 'insert into business_photos (business_id, path) values ($1, $2) returning id', [F.BARBER, path]);
  const rls = (p) => assert.rejects(p, e => /row-level security/.test(e.message));
  try {
    for (const bad of [`business/${F.BARBER}/a/b.jpg`, `business/${F.BARBER}/`, `business/${F.BARBER}`,
      `business/${F.BARBER}//x.jpg`, `business/${F.SPA}/x.jpg`, `staff/${F.BARBER}/x.jpg`]) {
      await rls(add(bad));
    }
    await add(`business/${F.BARBER}/m1abc-x1y2z3.jpg`);
    // Rows from before keep their paths (only new rows are checked).
    await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.BARBER, `business/${F.BARBER}/old/one.jpg`]);
    assert.equal((await one('select count(*)::int n from business_photos where business_id = $1', [F.BARBER])).n, 2);
  } finally {
    await db.query('delete from business_photos');
  }
});

// ---------------------------------------------------------------- the job
test('the clean-up job runs every 15 minutes where pg_cron exists', async () => {
  assert.equal((await one(`select count(*)::int n from pg_namespace where nspname = 'cron'`)).n, 0); // nothing here
  const sql = readFileSync(new URL('../migrations/0040_storage_cleanup.sql', import.meta.url), 'utf8');
  const block = sql.match(/do \$outer\$[\s\S]*?\$outer\$;/)[0];
  await db.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
    insert into cron.job (jobname, schedule, command) values
      ('notify-dispatch', '* * * * *', 'select 1;'), ('pet-reminders', '0 6 * * *', 'select 2;');
    create function cron.unschedule(p_name text) returns boolean language sql as $$
      delete from cron.job where jobname = p_name returning true $$;
    create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command) returning jobid $$;
  `);
  try {
    await db.exec(block);
    await db.exec(block); // re-running replaces the job
    assert.deepEqual((await db.query('select jobname, schedule, command from cron.job order by jobname')).rows, [
      { jobname: 'notify-dispatch', schedule: '* * * * *', command: 'select 1;' },
      { jobname: 'pet-reminders', schedule: '0 6 * * *', command: 'select 2;' },
      { jobname: 'storage-cleanup', schedule: '*/15 * * * *', command: 'select public._cleanup_post();' },
    ]);
  } finally {
    await db.exec('drop schema cron cascade');
  }
});

// ---------------------------------------------------------------- privileges
test('privileges: the clean-up functions and the queue are server-only', async () => {
  for (const sig of ['_cleanup_post()', '_project_url()', '_cleanup_settle(text,text[],jsonb)']) {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal((await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).ok,
        false, `${role} ${sig}`);
    }
  }
  for (const role of ['anon', 'authenticated']) {
    for (const priv of ['select', 'insert', 'update', 'delete']) {
      assert.equal((await one(`select has_table_privilege($1, 'storage_cleanup', $2) ok`, [role, priv])).ok, false, `${role} ${priv}`);
    }
  }
  await assert.rejects(as(db, null, 'select _cleanup_post()'), /permission denied/);
  assert.deepEqual(await posts(), []);
});
