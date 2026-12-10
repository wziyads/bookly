import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 30 (0053): a business that enters pending (a registration, or a resubmission after a rejection) queues one
// business_pending push per admin (not the business's own owner), with data.resubmitted; _notif_text names the
// business and opens the admin screen; the push carries no business key (the app would enter business mode).
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const NEW_OWNER = '00000000-0000-0000-0000-000000000049';
const ADMIN2 = '00000000-0000-0000-0000-000000000149';
const OTHER_OWNER = '00000000-0000-0000-0000-000000000249';
await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [NEW_OWNER, ADMIN2, OTHER_OWNER]);
await db.query('update profiles set is_admin = true where id = $1', [ADMIN2]);

// Fakes for the two HTTP wrappers, as in 25: requests are recorded.
await db.exec(`
  create table fake_requests (id bigserial primary key, url text, body jsonb);
  create or replace function _http_post(p_url text, p_body jsonb) returns bigint language sql as $$
    insert into fake_requests (url, body) values (p_url, p_body) returning id $$;
`);
const TOKEN = 'ExponentPushToken[adminadminadminadmin49]';

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
// A registration of the new owner's (the guard makes it pending).
const signUp = async ({ name = 'نشاط جديد', nameEn = null, owner = NEW_OWNER } = {}) => (await as(db, owner,
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves)
   values ($1, 'barber', $2, coalesce($3::text, ''), $4, '1010123456', 'men') returning id`, [owner, name, nameEn, F.BURAYDAH])).rows[0].id;
const decide = (id, st, note = '') => as(db, F.ADMIN, 'select admin_set_business_status($1, $2::business_status, $3)', [id, st, note]);
const resubmit = id => as(db, NEW_OWNER, 'select resubmit_business($1)', [id]);
const status = async id => (await one('select status::text s from businesses where id = $1', [id])).s;
const pendingPushes = async id => (await db.query(
  `select user_id, channel, phone, booking_id, data from notifications
    where kind = 'business_pending' and business_id = $1 order by created_at, user_id`, [id])).rows;
const text = async nid => (await db.query('select title, body, open from _notif_text($1, now())', [nid])).rows.map(r => ({ ...r, body: bare(r.body) }));

beforeEach(async () => {
  await db.exec('delete from push_messages; delete from notifications; delete from push_tokens; delete from fake_requests;');
  await db.query(`update profiles set locale = 'ar' where id = any($1)`, [[F.ADMIN, ADMIN2]]);
  await db.query('update profiles set is_admin = true where id = any($1)', [[F.ADMIN, ADMIN2]]);
});

test('the kind exists', async () => {
  assert.equal((await one(`select 'business_pending'::notification_kind::text k`)).k, 'business_pending');
});

test('a registration queues one push per admin, none for anyone else, resubmitted false', async () => {
  const id = await signUp();
  const rows = await pendingPushes(id);
  assert.deepEqual(rows.map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  for (const r of rows) {
    assert.deepEqual({ channel: r.channel, phone: r.phone, booking_id: r.booking_id, data: r.data },
      { channel: 'push', phone: null, booking_id: null, data: { resubmitted: false } });
  }
  // nothing else for this business, and nothing for the owner or the customers
  const all = (await db.query('select kind::text, user_id from notifications where business_id = $1', [id])).rows;
  assert.equal(all.length, 2);
  assert.ok(!all.some(r => [NEW_OWNER, F.OWNER, F.CUST_M].includes(r.user_id)));
});

test('reject, then resubmit: one more per admin, resubmitted true', async () => {
  const id = await signUp();
  await decide(id, 'rejected', 'السجل غير صحيح');
  assert.equal((await pendingPushes(id)).length, 2, 'the rejection queues none of this kind');
  await resubmit(id);
  assert.equal(await status(id), 'pending');
  const rows = await pendingPushes(id);
  assert.equal(rows.length, 4);
  const later = rows.filter(r => r.data.resubmitted === true);
  assert.deepEqual(later.map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  assert.equal(rows.filter(r => r.data.resubmitted === false).length, 2);
  // rejected and resubmitted once more: two more
  await decide(id, 'rejected', 'ما زال ناقصًا');
  await resubmit(id);
  assert.equal((await pendingPushes(id)).filter(r => r.data.resubmitted === true).length, 4);
});

test('approve, suspend and reinstate queue none of this kind; staying pending queues none', async () => {
  const id = await signUp();
  await db.exec('delete from notifications');
  // the owner edits while pending, and a status update that keeps it pending
  await as(db, NEW_OWNER, `update businesses set name_ar = 'اسم آخر' where id = $1`, [id]);
  await db.query('update businesses set status = status where id = $1', [id]);
  assert.deepEqual(await pendingPushes(id), []);
  await decide(id, 'approved');
  await decide(id, 'suspended', 'مخالفة');
  await decide(id, 'approved');
  assert.equal(await status(id), 'approved');
  assert.deepEqual(await pendingPushes(id), []);
  const kinds = (await db.query('select kind::text k from notifications where business_id = $1 order by created_at', [id])).rows.map(r => r.k);
  assert.deepEqual(kinds, ['business_approved', 'business_suspended', 'business_approved']);
});

test('an admin who registers a business is not told about their own; the other admins are', async () => {
  const r = await as(db, ADMIN2,
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves)
     values ($1, 'barber', 'نشاط المشرف', $2, '1010123456', 'men') returning id, status::text`, [ADMIN2, F.BURAYDAH]);
  const { id, status: st } = r.rows[0];
  assert.equal(st, 'pending');
  assert.deepEqual((await pendingPushes(id)).map(x => x.user_id), [F.ADMIN]);
});

test('a former admin hears nothing', async () => {
  await db.query('update profiles set is_admin = false where id = $1', [ADMIN2]);
  const id = await signUp();
  assert.deepEqual((await pendingPushes(id)).map(x => x.user_id), [F.ADMIN]);
});

// One account can register any number of businesses: its registrations push the admins once per 10 minutes.
const backdate = (id, minutes) => db.query(
  `update notifications set created_at = now() - make_interval(mins => $2) where business_id = $1`, [id, minutes]);

test('a second registration by the same owner within 10 minutes queues nothing new', async () => {
  const a = await signUp();
  assert.equal((await pendingPushes(a)).length, 2);
  const b = await signUp({ name: 'نشاط ثان' });
  assert.deepEqual(await pendingPushes(b), []);
  // still inside the window at 9 minutes
  await backdate(a, 9);
  const c = await signUp({ name: 'نشاط ثالث' });
  assert.deepEqual(await pendingPushes(c), []);
  assert.equal(await status(c), 'pending');
});

test('a different owner still notifies inside the window', async () => {
  const a = await signUp();
  const b = await signUp({ owner: OTHER_OWNER, name: 'نشاط آخر' });
  assert.equal((await pendingPushes(a)).length, 2);
  assert.deepEqual((await pendingPushes(b)).map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
});

test('after the window the same owner notifies again', async () => {
  const a = await signUp();
  await backdate(a, 11);
  const b = await signUp({ name: 'نشاط ثان' });
  const rows = await pendingPushes(b);
  assert.deepEqual(rows.map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  assert.ok(rows.every(r => r.data.resubmitted === false));
});

test('a resubmission inside the window still notifies', async () => {
  const a = await signUp();
  const b = await signUp({ name: 'نشاط ثان' });
  assert.deepEqual(await pendingPushes(b), []);
  await decide(b, 'rejected', 'ناقص');
  await resubmit(b);
  const rows = await pendingPushes(b);
  assert.deepEqual(rows.map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  assert.ok(rows.every(r => r.data.resubmitted === true));
  // and the first one's resubmission too, right after
  await decide(a, 'rejected', 'ناقص');
  await resubmit(a);
  assert.equal((await pendingPushes(a)).filter(r => r.data.resubmitted === true).length, 2);
});

test("a resubmission never holds back another business's registration", async () => {
  const a = await signUp();
  await backdate(a, 11); // the registration push of a is outside the window
  await decide(a, 'rejected', 'ناقص');
  await resubmit(a); // its resubmission push is inside it
  assert.equal((await pendingPushes(a)).filter(r => r.data.resubmitted === true).length, 2);
  const b = await signUp({ name: 'نشاط ثان' });
  const rows = await pendingPushes(b);
  assert.deepEqual(rows.map(r => r.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  assert.ok(rows.every(r => r.data.resubmitted === false));
});

test('a failing queue never blocks a registration or a resubmission', async () => {
  const original = (await one(`select pg_get_functiondef('_queue'::regproc) d`)).d;
  await db.exec(`create or replace function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
    p_business uuid, p_after timestamptz, p_data jsonb default '{}') returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
  try {
    const id = await signUp();
    assert.ok(id);
    assert.equal(await status(id), 'pending');
    await decide(id, 'rejected', 'ناقص');
    await resubmit(id);
    assert.equal(await status(id), 'pending');
    assert.deepEqual(await pendingPushes(id), []);
  } finally {
    await db.exec(original);
  }
});

test('_notif_text: Arabic and English, a new registration and a resubmission; opens the admin screen', async () => {
  await db.query(`update profiles set locale = 'en' where id = $1`, [ADMIN2]);
  const id = await signUp({ name: 'صالون الورد', nameEn: 'Rose Salon' });
  const textFor = async (uid, resubmitted) => {
    const n = (await pendingPushes(id)).find(r => r.user_id === uid && r.data.resubmitted === resubmitted);
    const nid = (await one(
      `select id from notifications where kind = 'business_pending' and business_id = $1 and user_id = $2 and data = $3::jsonb`,
      [id, uid, JSON.stringify(n.data)])).id;
    return text(nid);
  };
  assert.deepEqual(await textFor(F.ADMIN, false), [{
    title: 'منشأة بانتظار المراجعة', body: 'سُجّلت منشأة صالون الورد وتنتظر قرارك.', open: `/admin/business/${id}` }]);
  assert.deepEqual(await textFor(ADMIN2, false), [{
    title: 'A business is waiting for review', body: 'Rose Salon registered and is waiting for your decision.', open: `/admin/business/${id}` }]);
  await decide(id, 'rejected', 'ناقص');
  await resubmit(id);
  assert.deepEqual(await textFor(F.ADMIN, true), [{
    title: 'منشأة بانتظار المراجعة', body: 'أعادت منشأة صالون الورد إرسال بياناتها للمراجعة.', open: `/admin/business/${id}` }]);
  assert.deepEqual(await textFor(ADMIN2, true), [{
    title: 'A business is waiting for review', body: 'Rose Salon resubmitted its details for review.', open: `/admin/business/${id}` }]);
});

test('_notif_text in English without an English name uses the Arabic one', async () => {
  await db.query(`update profiles set locale = 'en' where id = $1`, [F.ADMIN]);
  const id = await signUp({ name: 'حلاق الحي' });
  const nid = (await one(`select id from notifications where kind = 'business_pending' and business_id = $1 and user_id = $2`, [id, F.ADMIN])).id;
  assert.deepEqual((await text(nid))[0].body, 'حلاق الحي registered and is waiting for your decision.');
});

test('_notif_text renders nothing once the business is no longer pending, or the recipient is no longer an admin', async () => {
  const id = await signUp();
  const nidOf = async uid => (await one(
    `select id from notifications where kind = 'business_pending' and business_id = $1 and user_id = $2`, [id, uid])).id;
  const [a, b] = [await nidOf(F.ADMIN), await nidOf(ADMIN2)];
  assert.equal((await text(a)).length, 1);
  await db.query('update profiles set is_admin = false where id = $1', [ADMIN2]);
  assert.deepEqual(await text(b), []);
  await decide(id, 'approved');
  assert.deepEqual(await text(a), []);
});

test('the push carries only open: no business key, so the app does not enter business mode', async () => {
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN, F.ADMIN]);
  const id = await signUp({ name: 'نشاط جديد' });
  await db.query('select dispatch_notifications()');
  const reqs = (await db.query('select body from fake_requests')).rows;
  assert.equal(reqs.length, 1);
  const [msg] = reqs[0].body;
  assert.equal(msg.to, TOKEN);
  assert.equal(msg.title, 'منشأة بانتظار المراجعة');
  assert.equal(msg.body, 'سُجّلت منشأة نشاط جديد وتنتظر قرارك.');
  assert.deepEqual(msg.data, { open: `/admin/business/${id}` });
  assert.ok(!('business' in msg.data));
  // the other admin has no device: skipped, not failed
  assert.equal((await one(`select status, last_error from notifications where kind = 'business_pending' and user_id = $1`, [ADMIN2])).last_error,
    'no_token');
});

test('the trigger and its function: after insert or update of status; security definer, fixed search_path, no client grants', async () => {
  const t = await one(
    `select pg_get_triggerdef(t.oid) def from pg_trigger t
      where t.tgrelid = 'businesses'::regclass and t.tgname = 'notify_business_pending' and not t.tgisinternal`);
  assert.match(t.def, /AFTER INSERT OR UPDATE OF status ON public\.businesses FOR EACH ROW EXECUTE FUNCTION _notify_business_pending\(\)/);
  const f = await one(`select prosecdef, proconfig from pg_proc where proname = '_notify_business_pending'`);
  assert.deepEqual(f, { prosecdef: true, proconfig: ['search_path=public'] });
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).ok;
  for (const sig of ['_notify_business_pending()', '_notif_text(uuid,timestamptz)']) {
    for (const role of ['anon', 'authenticated', 'public']) assert.equal(await can(role, sig), false, `${role} ${sig}`);
  }
  // the decision trigger is still there and unchanged in scope
  const d = await one(
    `select pg_get_triggerdef(t.oid) def from pg_trigger t
      where t.tgrelid = 'businesses'::regclass and t.tgname = 'notify_business_status' and not t.tgisinternal`);
  assert.match(d.def, /AFTER UPDATE OF status ON public\.businesses FOR EACH ROW EXECUTE FUNCTION _notify_business_status\(\)/);
});
