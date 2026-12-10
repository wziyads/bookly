import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 55 (0067): a review can be reported, its author can delete it, the admins decide; reviews and replies pass a word
// filter; an author can be stopped from reviewing. No client function returns who reported or who wrote.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const call = (who, sql, p = []) => as(db, who, sql, p);

let nextUser = 3000;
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
const AUTHOR = await user('سارة العتيبي');
const AUTHOR2 = await user('Mona Second');
await db.query(`update businesses set name_en = 'Barber Shop' where id = $1`, [F.BARBER]);
await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);

const SHOP = {
  BARBER: [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1],
  SPA: [F.SPA, F.SPA_M, F.MASSAGE_M, F.TM],
};
let nextSlot = 0;
// A visit that ended recently: every booking gets its own two-hour slot (a staff member cannot overlap), `daysAgo` moves it back.
async function book(by, { shop = 'BARBER', status = 'completed', daysAgo = 0, group = null } = {}) {
  const start = `now() - make_interval(days => $6, hours => ${2 * (++nextSlot)})`;
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_gender,
       source, starts_at, ends_at, busy_until, price, status, group_id)
     values ($1, $2, $3, $4, $5, true, 'Customer', 'male', 'app', ${start}, ${start} + interval '30 minutes',
       ${start} + interval '30 minutes', 40, $7, $8)
     returning id`, [...SHOP[shop], by, daysAgo, status, group])).id;
}
// A visit and a review of it by `by`; returns the review id.
async function review(by = AUTHOR, { shop = 'BARBER', body = 'خدمة جيدة', rating = 4 } = {}) {
  const b = await book(by, { shop });
  return (await call(by, 'select submit_review($1, $2, $3) as id', [b, rating, body])).rows[0].id;
}
const report = (who, id, reason = 'offensive') => call(who, 'select report_review($1, $2)', [id, reason]);
const openReports = async id => (await one('select count(*)::int n from review_reports where review_id = $1 and handled_at is null', [id])).n;
const admin = (who, fn, ...args) => call(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args);
const publicIds = async () => (await call(null, 'select * from business_reviews($1, 50)', [F.BARBER])).rows.map(r => r.review_id);
const reviewRow = id => one('select hidden, reply, replied_at from reviews where id = $1', [id]);
const pushes = async id => (await rows(
  `select user_id, channel, business_id, data from notifications where kind = 'review_reported' and data ->> 'review_id' = $1 order by user_id`, [id]));
const text = async nid => (await rows('select title, body, open from _notif_text($1, now())', [nid])).map(r => ({ ...r, body: bare(r.body) }));

beforeEach(async () => {
  await db.exec('delete from push_messages; delete from notifications;');
  await db.query(`update profiles set locale = 'ar' where id = any($1)`, [[F.ADMIN, ADMIN2]]);
  await db.query('update profiles set is_admin = true where id = any($1)', [[F.ADMIN, ADMIN2]]);
});

// ---------------------------------------------------------------- who may report what
test('a customer reports a review they can see; a visitor is refused at the door', async () => {
  const id = await review();
  await expectVisitorRefused(report(null, id));
  await report(REP, id, 'false_info');
  const r = await one('select reporter_id, reason, handled_at from review_reports where review_id = $1', [id]);
  assert.deepEqual(r, { reporter_id: REP, reason: 'false_info', handled_at: null });
  // another business's owner reads it like any customer
  await report(F.OWNER2, id, 'other');
  assert.equal(await openReports(id), 2);
});

test('the reason must be one of the four; the review must exist', async () => {
  const id = await review();
  for (const bad of ['spam', '', 'OFFENSIVE', null]) await expectCode(report(REP, id, bad), 'invalid');
  for (const ok of ['offensive', 'false_info', 'private_info', 'other']) await report(REP2, id, ok);
  assert.equal((await one('select count(*)::int n from review_reports where reporter_id = $1', [REP2])).n, 1, 'one per person');
  await expectCode(report(REP, uid(999999)), 'not_found');
});

test('the author cannot report their own review, but can once the business has replied: the reply may be the insult', async () => {
  const id = await review();
  await expectCode(report(AUTHOR, id), 'forbidden');
  assert.equal(await openReports(id), 0);
  await call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'رد جارح']);
  await report(AUTHOR, id);
  assert.equal(await openReports(id), 1);
  assert.equal((await pushes(id)).length, 2);
});

test('a hidden review is not found for a customer; the business owner and staff still report it', async () => {
  const id = await review();
  await call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [id]);
  await expectCode(report(REP, id), 'not_found');
  await expectCode(report(F.OWNER2, id), 'not_found');
  await report(F.OWNER, id);
  await report(F.STAFF_USER, id, 'private_info');
  assert.equal(await openReports(id), 2);
});

test('a review of a business that is not approved: found by its owner only', async () => {
  const id = await review(AUTHOR, { shop: 'SPA' });
  await db.query(`update businesses set status = 'suspended', status_note = 'x' where id = $1`, [F.SPA]);
  try {
    await expectCode(report(REP, id), 'not_found');
    await report(F.OWNER2, id); // the owner of the suspended business
    assert.equal(await openReports(id), 1);
  } finally {
    await db.query(`update businesses set status = 'approved', status_note = '' where id = $1`, [F.SPA]);
  }
});

test('reporting twice does nothing and raises nothing, also after the report was handled', async () => {
  const id = await review();
  await report(REP, id, 'offensive');
  await report(REP, id, 'other');
  assert.deepEqual(await rows('select reason from review_reports where review_id = $1', [id]), [{ reason: 'offensive' }]);
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
  await report(REP, id, 'false_info');
  assert.equal(await openReports(id), 0, 'the handled report stays handled');
  assert.equal((await pushes(id)).length, 2, 'and tells nobody again');
});

test('more than 20 reports by one person in 24 hours: too_many_reports; a repeat still passes; a day later it passes', async () => {
  const ids = [];
  for (let i = 0; i < 21; i++) ids.push(await review(AUTHOR2));
  for (const id of ids.slice(0, 20)) await report(REP3, id);
  await expectCode(report(REP3, ids[20]), 'too_many_reports');
  await report(REP3, ids[0]); // already reported: nothing, no error
  assert.equal((await one('select count(*)::int n from review_reports where reporter_id = $1', [REP3])).n, 20);
  await report(REP2, ids[20]); // someone else is not held back
  await db.query(`update review_reports set created_at = now() - interval '25 hours' where reporter_id = $1`, [REP3]);
  await report(REP3, ids[20]);
});

// ---------------------------------------------------------------- the admins hear about it
test('the first open report tells each admin once; the second tells nobody; the next after it was handled tells again', async () => {
  const id = await review();
  await report(REP, id);
  const first = await pushes(id);
  assert.deepEqual(first.map(p => p.user_id).sort(), [F.ADMIN, ADMIN2].sort());
  for (const p of first) assert.deepEqual({ c: p.channel, b: p.business_id }, { c: 'push', b: F.BARBER });
  await report(REP2, id);
  assert.equal((await pushes(id)).length, 2);
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
  await report(REP3, id);
  assert.equal((await pushes(id)).length, 4);
  assert.equal(await openReports(id), 1);
});

test('the reporter is left out when they are an admin', async () => {
  const id = await review();
  await report(ADMIN2, id);
  assert.deepEqual((await pushes(id)).map(p => p.user_id), [F.ADMIN]);
});

test('a failure to notify never undoes the report', async () => {
  const id = await review();
  const def = (await one(`select pg_get_functiondef('_queue(notification_kind, text, uuid, text, uuid, uuid, timestamptz, jsonb)'::regprocedure) d`)).d;
  await db.exec(`create or replace function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
      p_business uuid, p_after timestamptz, p_data jsonb default '{}') returns void
    language plpgsql security definer set search_path = public as $$ begin raise exception 'queue is down'; end $$`);
  try {
    await report(REP, id);
  } finally {
    await db.exec(def);
  }
  assert.equal(await openReports(id), 1);
  assert.equal((await pushes(id)).length, 0);
});

test('the push text: only while the review has an open report and the recipient is an admin; names the business, never the review', async () => {
  const id = await review(AUTHOR, { body: 'نص التقييم السري' });
  await report(REP, id);
  const nid = (await one(`select id from notifications where kind = 'review_reported' and user_id = $1`, [F.ADMIN])).id;
  assert.deepEqual(await text(nid), [{
    title: 'بلاغ عن تقييم', body: 'أُبلغ عن تقييم في Barber. افتح التطبيق لمراجعته.', open: '/admin/reviews' }]);
  await db.query(`update profiles set locale = 'en' where id = $1`, [F.ADMIN]);
  assert.deepEqual(await text(nid), [{
    title: 'A review was reported', body: 'A review of Barber Shop was reported. Open the app to look at it.', open: '/admin/reviews' }]);
  for (const t of await text(nid)) assert.ok(!JSON.stringify(t).includes('السري'));
  // no longer an admin: nothing
  await db.query('update profiles set is_admin = false where id = $1', [F.ADMIN]);
  assert.deepEqual(await text(nid), []);
  await db.query('update profiles set is_admin = true where id = $1', [F.ADMIN]);
  assert.equal((await text(nid)).length, 1);
  // handled: nothing
  await call(ADMIN2, 'select admin_keep_review($1)', [id]);
  assert.deepEqual(await text(nid), []);
});

// ---------------------------------------------------------------- the author's own review
test('my_review: the caller\'s own review of the booking, or no row', async () => {
  const b = await book(AUTHOR);
  assert.deepEqual((await call(AUTHOR, 'select * from my_review($1)', [b])).rows, []);
  const rid = (await call(AUTHOR, 'select submit_review($1, 5, $2) as id', [b, 'ممتاز'])).rows[0].id;
  const mine = (await call(AUTHOR, 'select * from my_review($1)', [b])).rows;
  assert.equal(mine.length, 1);
  assert.deepEqual(Object.keys(mine[0]), ['review_id', 'rating', 'body', 'created_at', 'reply', 'replied_at', 'hidden']);
  assert.deepEqual({ ...mine[0], created_at: null }, {
    review_id: rid, rating: 5, body: 'ممتاز', created_at: null, reply: null, replied_at: null, hidden: false });
  await call(F.OWNER, 'select reply_to_review($1, $2)', [rid, 'شكرًا لك']);
  const withReply = (await call(AUTHOR, 'select * from my_review($1)', [b])).rows[0];
  assert.equal(withReply.reply, 'شكرًا لك');
  assert.ok(withReply.replied_at);
  // not the author's, not the owner's, not a visitor's
  assert.deepEqual((await call(AUTHOR2, 'select * from my_review($1)', [b])).rows, []);
  assert.deepEqual((await call(F.OWNER, 'select * from my_review($1)', [b])).rows, []);
  await expectVisitorRefused(call(null, 'select * from my_review($1)', [b]));
  // hidden: still returned to its author, marked
  await call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [rid]);
  assert.equal((await call(AUTHOR, 'select * from my_review($1)', [b])).rows[0].hidden, true);
});

test('my_review finds a group\'s review from any of the booker\'s rows', async () => {
  const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`, [F.BARBER, AUTHOR])).id;
  const a = await book(AUTHOR, { group: g, daysAgo: 4 });
  const b = await book(AUTHOR, { group: g, daysAgo: 4 });
  const rid = (await call(AUTHOR, 'select submit_review($1, 3) as id', [a])).rows[0].id;
  for (const k of [a, b]) assert.equal((await call(AUTHOR, 'select * from my_review($1)', [k])).rows[0]?.review_id, rid);
  await call(AUTHOR, 'select delete_my_review($1)', [rid]);
  for (const k of [a, b]) assert.deepEqual((await call(AUTHOR, 'select * from my_review($1)', [k])).rows, []);
});

test('delete_my_review: the author deletes it, with its reply and reports; the visit can be reviewed again', async () => {
  const b = await book(AUTHOR);
  const rid = (await call(AUTHOR, 'select submit_review($1, 2, $2) as id', [b, 'عادي'])).rows[0].id;
  await call(F.OWNER, 'select reply_to_review($1, $2)', [rid, 'نعتذر']);
  await report(REP, rid);
  await expectVisitorRefused(call(null, 'select delete_my_review($1)', [rid]));
  await call(AUTHOR, 'select delete_my_review($1)', [rid]);
  assert.equal((await one('select count(*)::int n from reviews where id = $1', [rid])).n, 0);
  assert.equal((await one('select count(*)::int n from review_reports where review_id = $1', [rid])).n, 0);
  assert.ok(!(await publicIds()).includes(rid));
  assert.ok((await call(AUTHOR, 'select my_reviewable_bookings() id')).rows.some(r => r.id === b));
  const again = (await call(AUTHOR, 'select submit_review($1, 5, $2) as id', [b, 'أفضل الآن'])).rows[0].id;
  assert.notEqual(again, rid);
  await expectCode(call(AUTHOR, 'select delete_my_review($1)', [uid(999998)]), 'not_found');
});

test('delete_my_review: someone else\'s review is not found and stays; a hidden one cannot be deleted', async () => {
  const rid = await review(AUTHOR);
  for (const who of [AUTHOR2, F.OWNER, F.ADMIN, REP]) await expectCode(call(who, 'select delete_my_review($1)', [rid]), 'not_found');
  assert.equal((await one('select count(*)::int n from reviews where id = $1', [rid])).n, 1);
  await call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [rid]);
  await expectCode(call(AUTHOR, 'select delete_my_review($1)', [rid]), 'forbidden');
  assert.equal((await reviewRow(rid)).hidden, true);
  // and writing it again is no way round: the booking still has its (hidden) review
  const b = (await one('select booking_id from reviews where id = $1', [rid])).booking_id;
  await expectCode(call(AUTHOR, 'select submit_review($1, 5, $2)', [b, 'جديد']), 'already_reviewed');
});

test('after the 30 days the deleted review cannot be written again', async () => {
  const b = await book(AUTHOR, { daysAgo: 20 });
  const rid = (await call(AUTHOR, 'select submit_review($1, 4) as id', [b])).rows[0].id;
  await db.query(`update bookings set starts_at = now() - interval '40 days', ends_at = now() - interval '40 days' + interval '30 minutes',
    busy_until = now() - interval '40 days' + interval '30 minutes' where id = $1`, [b]);
  await call(AUTHOR, 'select delete_my_review($1)', [rid]);
  await expectCode(call(AUTHOR, 'select submit_review($1, 4)', [b]), 'not_reviewable');
});

// ---------------------------------------------------------------- the filter
const seeded = async () => (await rows('select word from review_words order by word')).map(r => r.word);
const ok = async t => (await one('select _review_text_ok($1) ok', [t])).ok;
const tashkeel = w => [...w].join('\u064e\u0651') + '\u064b'; // fatha, shadda between the letters, tanween at the end

test('the word list: already normalised, none with an ordinary use', async () => {
  const words = await seeded();
  assert.ok(words.length >= 25 && words.length <= 70, String(words.length));
  for (const w of words) assert.equal((await one('select _ar_norm($1) n', [w])).n, w);
  for (const w of ['كلب', 'حمار', 'وسخ', 'dirty', 'dog', 'ass', 'bitch', 'dick', 'shit', 'قذر']) assert.ok(!words.includes(w), w);
  assert.ok(words.some(w => /^[a-z]+$/.test(w)) && words.some(w => /^[ء-ي]+$/.test(w)));
  // a mistake in a later insert is refused, not stored silently
  await assert.rejects(db.query(`insert into review_words (word) values ('Two Words')`));
  await assert.rejects(db.query(`insert into review_words (word) values ('three word phrase')`)); // two at most
  await assert.rejects(db.query(`insert into review_words (word) values ('أحمق')`)); // not in its normal form
});

test('every seeded word is refused alone, in a sentence, with a prefix, with diacritics and in capitals', async () => {
  for (const w of await seeded()) {
    const arabic = /[ء-ي]/.test(w);
    assert.equal(await ok(w), false, w);
    assert.equal(await ok(`الخدمة سيئة ${w} جدا`), false, w);
    assert.equal(await ok(`${w}!!`), false, w);
    if (arabic) {
      for (const pre of ['و', 'ال', 'يا', 'وال']) assert.equal(await ok(`${pre}${w}`), false, pre + w);
      assert.equal(await ok(tashkeel(w)), false, w + ' with diacritics');
      assert.equal(await ok([...w].join('\u0640')), false, w + ' with tatweel');
      assert.equal(await ok([...w].join('\u200c')), false, w + ' with joiners');
    } else {
      assert.equal(await ok(w.toUpperCase()), false, w);
      assert.equal(await ok(`You ${w[0].toUpperCase()}${w.slice(1)}.`), false, w);
    }
  }
  // the spelling variants the normaliser folds: ة/ه, أ/ا, ى/ي
  assert.equal(await ok('يا شرموطة'), false);
  assert.equal(await ok('لوطى'), false);
  // Persian ی and ک, which some keyboards type
  assert.equal(await ok('من\u06CCو\u06A9'), false);
  // the insult that is written as two words
  for (const t of ['كس أمك', 'يا كس  امك', 'كس\nامك', 'وكس اختك يا غبي']) assert.equal(await ok(t), false, t);
});

test('a word inside another word never matches; honest reviews pass', async () => {
  for (const t of [
    'الدخول سهل والموقف قريب', // دخول contains خول
    'ساحة العرصات واسعة', // عرصات contains عرص
    'Scunthorpe is a town', 'fire retardant paint', 'a class assistant', 'who are you',
    'كلب صغير تم تطعيمه', 'الحمار والحصان في الاسطبل', 'المكان وسخ قليلا', 'the room was dirty', 'my dog was shitting',
    'الكس حلاق ممتاز', 'سلم على امك', 'Alex and Nick are great', // الكس (Alex) is not ال + a word
    'خدمة ممتازة', 'الحلاق ممتاز وسريع', 'I love it. Great staff!', '', '   ', 'جيد جدا ٥ نجوم',
  ]) assert.equal(await ok(t), true, t);
  assert.equal(await ok(null), true);
});

test('submit_review and reply_to_review refuse a bad word with bad_words and save nothing', async () => {
  const b = await book(AUTHOR);
  await expectCode(call(AUTHOR, 'select submit_review($1, 1, $2)', [b, 'الموظف يا منيوك']), 'bad_words');
  assert.equal((await one('select count(*)::int n from reviews where booking_id = $1', [b])).n, 0);
  assert.ok((await call(AUTHOR, 'select my_reviewable_bookings() id')).rows.some(r => r.id === b));
  const rid = (await call(AUTHOR, 'select submit_review($1, 4, $2) as id', [b, 'تعامل راقي'])).rows[0].id;
  await expectCode(call(F.OWNER, 'select reply_to_review($1, $2)', [rid, 'you are a motherfucker']), 'bad_words');
  assert.equal((await reviewRow(rid)).reply, null);
  await call(F.OWNER, 'select reply_to_review($1, $2)', [rid, 'نشكر ملاحظتك']);
  assert.equal((await reviewRow(rid)).reply, 'نشكر ملاحظتك');
  await expectCode(call(F.OWNER, 'select reply_to_review($1, $2)', [rid, 'يا حقير و كسمك']), 'bad_words');
  assert.equal((await reviewRow(rid)).reply, 'نشكر ملاحظتك');
});

// ---------------------------------------------------------------- admin
test('the reported list: only reviews with an open report, the oldest open report first', async () => {
  await db.query('update review_reports set handled_at = now() where handled_at is null'); // those of the tests before
  const a = await review(AUTHOR);
  const b = await review(AUTHOR2);
  const c = await review(AUTHOR);
  await report(REP, b, 'offensive');
  await report(REP, a, 'private_info');
  await db.query(`update review_reports set created_at = now() - interval '2 hours' where review_id = $1`, [a]);
  await report(REP2, a, 'offensive');
  await report(REP3, a, 'offensive');
  const list = (await call(F.ADMIN, 'select * from admin_reviews(null, 50, 0, true)')).rows;
  assert.deepEqual(list.map(r => r.review_id), [a, b]);
  assert.deepEqual(list.map(r => [r.reports, r.reasons, r.author_blocked]), [[3, ['offensive', 'private_info'], false], [1, ['offensive'], false]]);
  assert.ok(!list.some(r => r.review_id === c));
  // the hidden filter still applies on top
  assert.deepEqual((await call(F.ADMIN, 'select * from admin_reviews(true, 50, 0, true)')).rows, []);
  // handled reports leave the tab and the count; a new one comes back as one
  await call(F.ADMIN, 'select admin_keep_review($1)', [a]);
  assert.deepEqual((await call(F.ADMIN, 'select review_id from admin_reviews(null, 50, 0, true)')).rows.map(r => r.review_id), [b]);
  await report(F.OWNER, a, 'other');
  const back = (await call(F.ADMIN, 'select * from admin_reviews(null, 50, 0, true)')).rows.find(r => r.review_id === a);
  assert.deepEqual([back.reports, back.reasons], [1, ['other']]);
  await call(F.ADMIN, 'select admin_keep_review($1)', [a]);
  await call(F.ADMIN, 'select admin_keep_review($1)', [b]);
});

test('the old call of admin_reviews works as before, with the new columns at the end', async () => {
  const id = await review(AUTHOR);
  await report(REP, id);
  for (const sql of ['select * from admin_reviews()', 'select * from admin_reviews(null)', 'select * from admin_reviews(null, 50, 0)',
                     'select * from admin_reviews(p_limit => 100)']) {
    const all = (await call(F.ADMIN, sql)).rows;
    assert.ok(all.some(r => r.review_id === id), sql);
  }
  const r = (await call(F.ADMIN, 'select * from admin_reviews()')).rows.find(x => x.review_id === id);
  assert.deepEqual(Object.keys(r), ['review_id', 'business_id', 'business_name_ar', 'business_name_en', 'rating', 'body', 'author',
    'created_at', 'reply', 'hidden', 'service_name_ar', 'service_name_en', 'reports', 'reasons', 'author_blocked']);
  assert.equal(r.reports, 1);
  assert.equal(r.author, 'سارة');
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
});

test('keep marks the reports handled and changes nothing else', async () => {
  const id = await review(AUTHOR);
  await call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'شكرًا']);
  await report(REP, id);
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
  assert.equal(await openReports(id), 0);
  assert.equal((await one('select count(*)::int n from review_reports where review_id = $1 and handled_at is not null', [id])).n, 1);
  const r = await reviewRow(id);
  assert.deepEqual({ h: r.hidden, reply: r.reply }, { h: false, reply: 'شكرًا' });
  assert.ok((await publicIds()).includes(id));
});

test('hide and show each mark the open reports handled', async () => {
  const id = await review(AUTHOR);
  await report(REP, id);
  await call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [id]);
  assert.deepEqual([(await reviewRow(id)).hidden, await openReports(id)], [true, 0]);
  await report(F.OWNER, id); // the owner still sees it
  assert.equal(await openReports(id), 1);
  await call(F.ADMIN, 'select admin_set_review_hidden($1, false)', [id]);
  assert.deepEqual([(await reviewRow(id)).hidden, await openReports(id)], [false, 0]);
  await expectCode(call(F.ADMIN, 'select admin_set_review_hidden($1, null)', [id]), 'invalid');
  await expectCode(call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [uid(999997)]), 'not_found');
});

test('remove reply clears it, keeps the customer\'s review visible, and marks the reports handled', async () => {
  const id = await review(AUTHOR, { rating: 5, body: 'رائع' });
  await call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'رد المنشأة']);
  await report(REP, id, 'offensive');
  await call(F.ADMIN, 'select admin_remove_reply($1)', [id]);
  const r = await reviewRow(id);
  assert.deepEqual({ h: r.hidden, reply: r.reply, at: r.replied_at }, { h: false, reply: null, at: null });
  assert.equal(await openReports(id), 0);
  const pub = (await call(null, 'select * from business_reviews($1, 50)', [F.BARBER])).rows.find(x => x.review_id === id);
  assert.deepEqual([pub.rating, pub.body, pub.reply], [5, 'رائع', null]);
});

test('a reply the admins removed cannot be written again, after hide and show too; other reviews still take one', async () => {
  const id = await review();
  const other = await review(AUTHOR2);
  await call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'رد جارح']);
  await call(F.ADMIN, 'select admin_remove_reply($1)', [id]);
  await expectCode(call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'رد جارح آخر']), 'reply_locked');
  await call(F.ADMIN, 'select admin_set_review_hidden($1, true)', [id]);
  await call(F.ADMIN, 'select admin_set_review_hidden($1, false)', [id]);
  await expectCode(call(F.OWNER, 'select reply_to_review($1, $2)', [id, 'رد جارح آخر']), 'reply_locked');
  assert.equal((await reviewRow(id)).reply, null);
  await call(F.OWNER, 'select reply_to_review($1, $2)', [other, 'شكرًا لك']);
  assert.equal((await reviewRow(other)).reply, 'شكرًا لك');
});

test('block hides every review of the author and handles their reports; unblock shows nothing by itself', async () => {
  const x1 = await review(AUTHOR);
  const x2 = await review(AUTHOR, { shop: 'SPA' });
  const y = await review(AUTHOR2);
  await report(REP, x1);
  await report(REP, x2, 'other');
  await report(REP, y);
  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, true)', [x1]);
  assert.deepEqual([(await reviewRow(x1)).hidden, (await reviewRow(x2)).hidden, (await reviewRow(y)).hidden], [true, true, false]);
  assert.deepEqual([await openReports(x1), await openReports(x2), await openReports(y)], [0, 0, 1]);
  assert.equal((await one('select count(*)::int n from review_blocks where profile_id = $1', [AUTHOR])).n, 1);
  const flagged = (await call(F.ADMIN, 'select review_id, author_blocked from admin_reviews() where review_id = any($1)', [[x1, x2, y]])).rows;
  assert.deepEqual(flagged.map(r => [r.review_id, r.author_blocked]).sort(), [[x1, true], [x2, true], [y, false]].sort());
  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, true)', [x2]); // twice: nothing
  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, false)', [x1]);
  assert.equal((await one('select count(*)::int n from review_blocks where profile_id = $1', [AUTHOR])).n, 0);
  assert.deepEqual([(await reviewRow(x1)).hidden, (await reviewRow(x2)).hidden], [true, true]);
  await expectCode(call(F.ADMIN, 'select admin_set_reviewer_blocked($1, null)', [x1]), 'invalid');
  await call(F.ADMIN, 'select admin_keep_review($1)', [y]);
});

test('every admin function refuses a customer, an owner and a visitor, and says not_found for a missing review', async () => {
  const id = await review(AUTHOR);
  const fns = [['admin_keep_review', id], ['admin_remove_reply', id], ['admin_set_reviewer_blocked', id, true],
               ['admin_set_review_hidden', id, true]];
  for (const [fn, ...args] of fns) {
    for (const who of [REP, AUTHOR, F.OWNER, F.STAFF_USER]) await expectCode(admin(who, fn, ...args), 'forbidden');
    await expectVisitorRefused(admin(null, fn, ...args));
    await expectCode(admin(F.ADMIN, fn, uid(999996), ...args.slice(1)), 'not_found');
  }
  for (const who of [REP, AUTHOR, F.OWNER]) {
    await expectCode(call(who, 'select * from admin_reviews(null, 50, 0, true)'), 'forbidden');
    await expectCode(call(who, 'select * from admin_reviews()'), 'forbidden');
  }
  await expectVisitorRefused(call(null, 'select * from admin_reviews(null, 50, 0, true)'));
  assert.deepEqual(await reviewRow(id), { hidden: false, reply: null, replied_at: null });
});

// ---------------------------------------------------------------- a blocked author
test('a blocked author has nothing to review, cannot submit, and gets no review request; unblocked, all of it returns', async () => {
  const BLOCKED = await user('Blocked Person');
  const b = await book(BLOCKED, { status: 'confirmed', daysAgo: 1 });
  await db.query(`update bookings set status = 'completed' where id = $1`, [b]); // queues the review request
  const nid = (await one(`select id from notifications where kind = 'review_request' and booking_id = $1`, [b])).id;
  assert.equal((await text(nid)).length, 1);
  assert.ok((await call(BLOCKED, 'select my_reviewable_bookings() id')).rows.some(r => r.id === b));

  const other = await review(BLOCKED);
  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, true)', [other]);
  assert.deepEqual((await call(BLOCKED, 'select my_reviewable_bookings() id')).rows, []);
  await expectCode(call(BLOCKED, 'select submit_review($1, 5)', [b]), 'not_reviewable');
  assert.deepEqual(await text(nid), []);
  // the hidden one cannot be deleted and rewritten either
  await expectCode(call(BLOCKED, 'select delete_my_review($1)', [other]), 'forbidden');

  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, false)', [other]);
  assert.equal((await text(nid)).length, 1);
  assert.ok((await call(BLOCKED, 'select my_reviewable_bookings() id')).rows.some(r => r.id === b));
  await call(BLOCKED, 'select submit_review($1, 5)', [b]);
});

// ---------------------------------------------------------------- deleting an account
test('an account that reported goes; the report stays, without the reporter', async () => {
  const GONE = await user('Gone Reporter');
  const id = await review(AUTHOR);
  await report(GONE, id, 'offensive');
  await call(GONE, 'select delete_my_account()');
  assert.deepEqual(await rows('select reporter_id, reason, handled_at from review_reports where review_id = $1', [id]),
    [{ reporter_id: null, reason: 'offensive', handled_at: null }]);
  assert.equal(await openReports(id), 1);
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
});

test('an account that was reported goes with its reviews and their reports', async () => {
  const GONE = await user('Gone Author');
  const id = await review(GONE);
  await report(REP, id);
  await call(GONE, 'select delete_my_account()');
  assert.equal((await one('select count(*)::int n from reviews where id = $1', [id])).n, 0);
  assert.equal((await one('select count(*)::int n from review_reports where review_id = $1', [id])).n, 0);
});

test('a blocked account goes with its block', async () => {
  const GONE = await user('Gone Blocked');
  const id = await review(GONE);
  await call(F.ADMIN, 'select admin_set_reviewer_blocked($1, true)', [id]);
  await call(GONE, 'select delete_my_account()');
  assert.equal((await one('select count(*)::int n from review_blocks where profile_id = $1', [GONE])).n, 0);
  assert.equal((await one('select count(*)::int n from profiles where id = $1', [GONE])).n, 0);
});

// ---------------------------------------------------------------- privileges, and who is named
test('the tables are closed to clients', async () => {
  for (const t of ['review_reports', 'review_blocks', 'review_words']) {
    const r = await one(`select has_table_privilege('anon', $1, 'select') a, has_table_privilege('authenticated', $1, 'select') u,
      has_table_privilege('authenticated', $1, 'insert') i, c.relrowsecurity rls
      from pg_class c where c.relname = $1`, [t]);
    assert.deepEqual(r, { a: false, u: false, i: false, rls: true }, t);
    await assert.rejects(call(REP, `select * from ${t}`), /permission denied/);
  }
});

test('the helpers are not callable by clients', async () => {
  await assert.rejects(call(REP, `select _review_text_ok('x')`), /permission denied/);
});

test('no client function returns who reported or who wrote', async () => {
  const id = await review(AUTHOR);
  await report(REP, id);
  const idLike = r => Object.keys(r).filter(k => /(^|_)(reporter|author|profile|user|booked_by)(_id)?$/.test(k) && k !== 'author');
  for (const [who, sql, args] of [
    [F.ADMIN, 'select * from admin_reviews(null, 50, 0, true)', []],
    [F.OWNER, 'select * from owner_reviews($1)', [F.BARBER]],
    [null, 'select * from business_reviews($1)', [F.BARBER]],
  ]) {
    const got = (await call(who, sql, args)).rows;
    assert.ok(got.length > 0, sql);
    for (const r of got) assert.deepEqual(idLike(r), [], sql);
    for (const r of got) assert.ok(!JSON.stringify(r).includes(AUTHOR) && !JSON.stringify(r).includes(REP), sql);
  }
  await call(F.ADMIN, 'select admin_keep_review($1)', [id]);
});
