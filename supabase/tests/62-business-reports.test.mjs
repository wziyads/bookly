import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 56 (0068): a business's page can be reported, the admins hear once and decide. No client function returns who reported.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const call = (who, sql, p = []) => as(db, who, sql, p);

let nextUser = 4000;
async function user(name, { admin = false } = {}) {
  const id = uid(nextUser++);
  await db.query('insert into auth.users (id) values ($1)', [id]);
  await db.query('update profiles set full_name = $2, is_admin = $3 where id = $1', [id, name, admin]);
  return id;
}
const ADMIN2 = await user('Admin Two', { admin: true });
const REP = await user('Reporter One');
const REP2 = await user('Reporter Two');
const REP3 = await user('Reporter Three');
await db.query(`update businesses set name_en = 'Barber Shop' where id = $1`, [F.BARBER]);
await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);

// A business of its own, so a test does not depend on the state another one left on the fixture's.
let nextBiz = 0;
async function biz(status = 'approved') {
  const id = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, status_note)
     values ($1, 'barber', $2, $3, $4, '1010000000', 'men', $5, $6) returning id`,
    [F.OWNER2, `منشأة ${++nextBiz}`, `Shop ${nextBiz}`, F.BURAYDAH, status === 'closed' ? 'approved' : status,
     ['rejected', 'suspended'].includes(status) ? 'x' : '']
  )).id;
  if (status === 'closed') await call(F.OWNER2, 'select close_business($1)', [id]);
  return id;
}
const report = (who, id, reason = 'photos') => call(who, 'select report_business($1, $2)', [id, reason]);
const openReports = async id => (await one('select count(*)::int n from business_reports where business_id = $1 and handled_at is null', [id])).n;
const admin = (who, fn, ...args) => call(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args);
const listed = async (who = F.ADMIN) => (await call(who, 'select * from admin_business_reports()')).rows;
const pushes = async id => (await rows(
  `select user_id, channel, business_id, data from notifications where kind = 'business_reported' and business_id = $1 order by user_id`, [id]));
const text = async nid => (await rows('select title, body, open from _notif_text($1, now())', [nid])).map(r => ({ ...r, body: bare(r.body) }));

beforeEach(async () => {
  await db.exec('delete from push_messages; delete from notifications; delete from business_reports;');
  await db.query(`update profiles set locale = 'ar' where id = any($1)`, [[F.ADMIN, ADMIN2]]);
  await db.query('update profiles set is_admin = true where id = any($1)', [[F.ADMIN, ADMIN2]]);
});

// ---------------------------------------------------------------- who may report what
test('a customer, and an owner of another business, report an approved business; a visitor is refused at the door', async () => {
  await expectVisitorRefused(report(null, F.BARBER));
  await report(REP, F.BARBER, 'false_info');
  const r = await one('select reporter_id, reason, handled_at from business_reports where business_id = $1', [F.BARBER]);
  assert.deepEqual(r, { reporter_id: REP, reason: 'false_info', handled_at: null });
  await report(F.OWNER2, F.BARBER, 'other'); // another business's owner reads it like any customer
  assert.equal(await openReports(F.BARBER), 2);
});

test('the owner and the linked staff of the business cannot report it', async () => {
  await expectCode(report(F.OWNER, F.BARBER), 'forbidden');
  await expectCode(report(F.STAFF_USER, F.BARBER), 'forbidden');
  assert.equal(await openReports(F.BARBER), 0);
  assert.deepEqual(await pushes(F.BARBER), []);
  // staff of one business report another
  await report(F.STAFF_USER, F.SPA);
});

test('a business that is not approved, or does not exist, is not found, for its owner too', async () => {
  for (const status of ['pending', 'suspended', 'rejected', 'closed']) {
    const id = await biz(status);
    await expectCode(report(REP, id), 'not_found');
    await expectCode(report(F.OWNER2, id), 'not_found');
    assert.equal(await openReports(id), 0, status);
  }
  await expectCode(report(REP, uid(999999)), 'not_found');
});

test('the reason must be one of the four', async () => {
  for (const bad of ['spam', '', 'OFFENSIVE', 'private_info', null]) await expectCode(report(REP, F.BARBER, bad), 'invalid');
  for (const ok of ['photos', 'offensive', 'false_info', 'other']) await report(REP2, F.BARBER, ok);
  assert.equal(await openReports(F.BARBER), 1, 'one open report per person');
});

test('twice while open does nothing and raises nothing; again after it was handled is a new report', async () => {
  await report(REP, F.BARBER, 'photos');
  await report(REP, F.BARBER, 'other');
  assert.deepEqual(await rows('select reason from business_reports where business_id = $1', [F.BARBER]), [{ reason: 'photos' }]);
  await call(F.ADMIN, 'select admin_keep_business($1)', [F.BARBER]);
  await report(REP, F.BARBER, 'false_info');
  assert.deepEqual(await rows('select reason, handled_at is null as open from business_reports where business_id = $1 order by created_at, reason', [F.BARBER]),
    [{ reason: 'photos', open: false }, { reason: 'false_info', open: true }]);
});

test('more than 20 reports by one person in 24 hours, handled ones included: too_many_reports; a repeat still passes', async () => {
  const ids = [];
  for (let i = 0; i < 21; i++) ids.push(await biz());
  for (const id of ids.slice(0, 20)) await report(REP3, id);
  await expectCode(report(REP3, ids[20]), 'too_many_reports');
  await report(REP3, ids[0]); // an open one already: nothing, no error
  await call(F.ADMIN, 'select admin_keep_business($1)', [ids[1]]);
  await expectCode(report(REP3, ids[20]), 'too_many_reports'); // handling does not give the count back
  assert.equal((await one('select count(*)::int n from business_reports where reporter_id = $1', [REP3])).n, 20);
  await report(REP2, ids[20]); // someone else is not held back
  await db.query(`update business_reports set created_at = now() - interval '25 hours' where reporter_id = $1`, [REP3]);
  await report(REP3, ids[20]);
});

test('the locks: the business row is shared, never for update, and the business is locked before the person', async () => {
  const def = (await one(`select pg_get_functiondef('report_business(uuid, text)'::regprocedure) d`)).d.replace(/--.*$/gm, '');
  assert.match(def, /from businesses where id = p_business_id for share/);
  assert.doesNotMatch(def, /for update/);
  const at = s => def.indexOf(s);
  assert.ok(at(`'business_report:'`) > 0 && at(`'business_report_person:'`) > at(`'business_report:'`));
});

// ---------------------------------------------------------------- the admins hear about it
test('the first open report tells each admin once; the second tells nobody; the next after it was handled tells again', async () => {
  await report(REP, F.BARBER);
  const first = await pushes(F.BARBER);
  assert.deepEqual(first.map(p => p.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  for (const p of first) assert.equal(p.channel, 'push');
  await report(REP2, F.BARBER);
  assert.equal((await pushes(F.BARBER)).length, 2);
  await call(F.ADMIN, 'select admin_keep_business($1)', [F.BARBER]);
  await report(REP3, F.BARBER);
  assert.equal((await pushes(F.BARBER)).length, 4);
  assert.equal(await openReports(F.BARBER), 1);
});

test('the push never names the reporter or the reason; the reporter is left out when they are an admin', async () => {
  await report(ADMIN2, F.BARBER, 'offensive');
  const got = await pushes(F.BARBER);
  assert.deepEqual(got.map(p => p.user_id), [F.ADMIN]);
  for (const p of got) assert.ok(!JSON.stringify(p).includes(ADMIN2) && !JSON.stringify(p).includes('offensive'));
});

test('a failure to notify never undoes the report', async () => {
  const def = (await one(`select pg_get_functiondef('_queue(notification_kind, text, uuid, text, uuid, uuid, timestamptz, jsonb)'::regprocedure) d`)).d;
  await db.exec(`create or replace function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
      p_business uuid, p_after timestamptz, p_data jsonb default '{}') returns void
    language plpgsql security definer set search_path = public as $$ begin raise exception 'queue is down'; end $$`);
  try {
    await report(REP, F.BARBER);
  } finally {
    await db.exec(def);
  }
  assert.equal(await openReports(F.BARBER), 1);
  assert.equal((await pushes(F.BARBER)).length, 0);
});

test('the push text: only while approved, with an open report, to an admin; names the business, never the reporter or the reason', async () => {
  await report(REP, F.BARBER, 'offensive');
  const nid = (await one(`select id from notifications where kind = 'business_reported' and user_id = $1`, [F.ADMIN])).id;
  const path = `/admin/business/${F.BARBER}`;
  assert.deepEqual(await text(nid), [{
    title: 'بلاغ عن منشأة', body: 'أُبلغ عن منشأة Barber. افتح التطبيق لمراجعتها.', open: path }]);
  await db.query(`update profiles set locale = 'en' where id = $1`, [F.ADMIN]);
  assert.deepEqual(await text(nid), [{
    title: 'A business was reported', body: 'Barber Shop was reported. Open the app to look at it.', open: path }]);
  for (const t of await text(nid)) assert.ok(!JSON.stringify(t).includes('Reporter') && !JSON.stringify(t).includes('offensive'));
  // no longer an admin: nothing
  await db.query('update profiles set is_admin = false where id = $1', [F.ADMIN]);
  assert.deepEqual(await text(nid), []);
  await db.query('update profiles set is_admin = true where id = $1', [F.ADMIN]);
  assert.equal((await text(nid)).length, 1);
  // suspended: nothing
  await db.query(`update businesses set status = 'suspended', status_note = 'x' where id = $1`, [F.BARBER]);
  assert.deepEqual(await text(nid), []);
  await db.query(`update businesses set status = 'approved', status_note = '' where id = $1`, [F.BARBER]);
  assert.equal((await text(nid)).length, 1);
  // handled: nothing
  await call(ADMIN2, 'select admin_keep_business($1)', [F.BARBER]);
  assert.deepEqual(await text(nid), []);
});

// ---------------------------------------------------------------- the admins decide
test('the reported list: approved businesses with open reports, the oldest open report first; counts and reasons', async () => {
  const a = await biz(), b = await biz(), c = await biz();
  await report(REP, b, 'photos');
  await report(REP, a, 'other');
  await report(REP2, a, 'photos');
  await report(REP3, a, 'photos');
  await report(REP, c, 'false_info');
  // b first, then c, then a
  await db.query(`update business_reports set created_at = now() - interval '3 hours' where business_id = $1`, [b]);
  await db.query(`update business_reports set created_at = now() - interval '2 hours' where business_id = $1 and reporter_id = $2`, [a, REP]);
  await db.query(`update business_reports set created_at = now() - interval '1 hour' where business_id = $1 and reporter_id <> $2`, [a, REP]);
  await db.query(`update business_reports set created_at = now() - interval '150 minutes' where business_id = $1`, [c]);
  const got = await listed();
  assert.deepEqual(got.map(r => r.business_id), [b, c, a]);
  assert.deepEqual(Object.keys(got[0]), ['business_id', 'name_ar', 'name_en', 'reports', 'reasons']);
  assert.deepEqual(got.map(r => r.reports), [1, 1, 3]);
  assert.deepEqual(got[2].reasons.slice().sort(), ['other', 'photos']);
  assert.equal(got[0].name_en, `Shop ${nextBiz - 1}`);
  // a handled report is not open: the older one leaves, the rest stay in order
  await call(F.ADMIN, 'select admin_keep_business($1)', [b]);
  assert.deepEqual((await listed()).map(r => r.business_id), [c, a]);
  // a business that is no longer approved is not listed, with its reports still open
  await db.query(`update businesses set status = 'suspended', status_note = 'x' where id = $1`, [c]);
  assert.deepEqual((await listed()).map(r => r.business_id), [a]);
  const closed = await biz();
  await report(REP, closed);
  await call(F.OWNER2, 'select close_business($1)', [closed]);
  assert.deepEqual((await listed()).map(r => r.business_id), [a]);
});

test('keep marks the open reports handled and changes nothing else', async () => {
  const id = await biz();
  await report(REP, id);
  await report(REP2, id, 'other');
  const before = await one('select status, status_note, status_changed_at from businesses where id = $1', [id]);
  await call(F.ADMIN, 'select admin_keep_business($1)', [id]);
  assert.equal(await openReports(id), 0);
  assert.deepEqual(await one('select status, status_note, status_changed_at from businesses where id = $1', [id]), before);
  assert.equal((await one('select count(*)::int n from business_reports where business_id = $1', [id])).n, 2, 'the rows stay');
  assert.deepEqual(await listed(), []);
  await call(F.ADMIN, 'select admin_keep_business($1)', [id]); // nothing open: fine
  await expectCode(admin(F.ADMIN, 'admin_keep_business', uid(999996)), 'not_found');
});

test('suspending answers the open reports, and a reinstated business starts clean', async () => {
  const id = await biz();
  await report(REP, id);
  await call(F.ADMIN, `select admin_set_business_status($1, 'suspended', 'سبب')`, [id]);
  assert.equal(await openReports(id), 0);
  assert.equal((await one('select status from businesses where id = $1', [id])).status, 'suspended');
  await call(F.ADMIN, `select admin_set_business_status($1, 'approved')`, [id]);
  assert.equal(await openReports(id), 0);
  assert.deepEqual(await listed(), []);
  // the same person may report it again now
  await report(REP, id);
  assert.equal(await openReports(id), 1);
});

test('a decision that is refused leaves the reports open', async () => {
  const id = await biz();
  await report(REP, id);
  await expectCode(call(F.ADMIN, `select admin_set_business_status($1, 'approved')`, [id]), 'invalid_transition');
  await expectCode(call(F.ADMIN, `select admin_set_business_status($1, 'suspended', '')`, [id]), 'note_required');
  assert.equal(await openReports(id), 1);
});

test('every admin function refuses a customer, an owner, staff and a visitor', async () => {
  await report(REP, F.SPA);
  const fns = [['admin_keep_business', F.SPA], ['admin_business_reports']];
  for (const [fn, ...args] of fns) {
    for (const who of [REP, F.OWNER, F.OWNER2, F.STAFF_USER]) await expectCode(admin(who, fn, ...args), 'forbidden');
    await expectVisitorRefused(admin(null, fn, ...args));
  }
  await expectCode(call(REP, 'select * from admin_business_reports()'), 'forbidden');
  await expectVisitorRefused(call(null, 'select * from admin_business_reports()'));
  assert.equal(await openReports(F.SPA), 1);
});

// ---------------------------------------------------------------- deleting an account
test('an account that reported goes; the report stays open, without the reporter', async () => {
  const GONE = await user('Gone Reporter');
  const id = await biz();
  await report(GONE, id, 'offensive');
  await call(GONE, 'select delete_my_account()');
  assert.deepEqual(await rows('select reporter_id, reason, handled_at from business_reports where business_id = $1', [id]),
    [{ reporter_id: null, reason: 'offensive', handled_at: null }]);
  assert.equal(await openReports(id), 1);
  assert.deepEqual((await listed()).map(r => r.business_id), [id]);
});

// ---------------------------------------------------------------- privileges, and who is named
test('the table is closed to clients', async () => {
  const r = await one(`select has_table_privilege('anon', 'business_reports', 'select') a,
    has_table_privilege('authenticated', 'business_reports', 'select') u,
    has_table_privilege('authenticated', 'business_reports', 'insert') i, c.relrowsecurity rls
    from pg_class c where c.relname = 'business_reports'`);
  assert.deepEqual(r, { a: false, u: false, i: false, rls: true });
  await assert.rejects(call(REP, 'select * from business_reports'), /permission denied/);
});

test('the new functions are for a signed-in person only', async () => {
  for (const sig of ['report_business(uuid, text)', 'admin_business_reports()', 'admin_keep_business(uuid)']) {
    const r = await one(`select has_function_privilege('anon', $1, 'execute') a, has_function_privilege('authenticated', $1, 'execute') u`, [sig]);
    assert.deepEqual(r, { a: false, u: true }, sig);
  }
});

test('no client function returns who reported', async () => {
  await report(REP, F.BARBER);
  const got = await listed();
  assert.ok(got.length > 0);
  for (const r of got) {
    assert.deepEqual(Object.keys(r).filter(k => /reporter|profile|user/.test(k)), []);
    assert.ok(!JSON.stringify(r).includes(REP));
  }
  const ret = (await one(`select pg_get_function_result('report_business(uuid, text)'::regprocedure) r`)).r;
  assert.equal(ret, 'void');
});
