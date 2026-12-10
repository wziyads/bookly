import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
await db.query(`update profiles set full_name = 'سارة العتيبي', phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.exec(`create or replace function _http_post(p_url text, p_body jsonb) returns bigint language sql as $$ select 1::bigint $$;`);

async function book({ by = F.CUST_M, start = `now() - interval '2 days'`, status = 'completed' } = {}) {
  return (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer', '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40, $6)
     returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, by, status])).rows[0].id;
}
const submit = (uid, booking, rating, body = '') => as(db, uid, 'select submit_review($1, $2, $3) as id', [booking, rating, body]);
const publicReviews = async () => (await as(db, null, 'select * from business_reviews($1)', [F.BARBER])).rows;
const summary = async () => (await as(db, null, 'select * from review_summaries($1::uuid[])', [[F.BARBER, F.SPA]])).rows;

test('only the booker of a completed visit from the last 30 days may review it, once', async () => {
  const done = await book();
  await expectCode(submit(F.CUST_F, done, 5), 'not_reviewable');
  await expectCode(submit(F.CUST_M, await book({ status: 'confirmed', start: `now() + interval '2 days'` }), 5), 'not_reviewable');
  await expectCode(submit(F.CUST_M, await book({ start: `now() - interval '31 days'` }), 5), 'not_reviewable');
  await expectVisitorRefused(submit(null, done, 5));
  await expectCode(submit(F.CUST_M, done, 6), 'invalid');
  await expectCode(submit(F.CUST_M, done, 0), 'invalid');
  await expectCode(submit(F.CUST_M, done, 5, 'x'.repeat(501)), 'too_long');
  assert.deepEqual((await as(db, F.CUST_M, 'select my_reviewable_bookings() id')).rows.map((r) => r.id).filter((id) => id === done), [done]);
  await submit(F.CUST_M, done, 4, '  خدمة ممتازة  ');
  await expectCode(submit(F.CUST_M, done, 5), 'already_reviewed');
  assert.ok(!(await as(db, F.CUST_M, 'select my_reviewable_bookings() id')).rows.some((r) => r.id === done));
});

test('public reviews show the first name and the service, never the phone or the author', async () => {
  const rows = await publicReviews();
  assert.ok(rows.length >= 1);
  const r = rows.find((x) => x.body === 'خدمة ممتازة');
  assert.equal(r.author, 'سارة');
  assert.equal(r.service_name_ar, 'Haircut');
  assert.equal(r.rating, 4);
  for (const k of Object.keys(r)) assert.ok(!['author_id', 'phone', 'person_phone', 'booked_by'].includes(k), k);
  assert.ok(!JSON.stringify(rows).includes('+9665'));
});

test('summaries: average to one decimal and count; hidden reviews are not shown or counted, but owner and admin see them', async () => {
  const b = await book({ start: `now() - interval '3 days'` });
  const id = (await submit(F.CUST_M, b, 5)).rows[0].id;
  assert.deepEqual((await summary()).map((r) => [r.business_id, Number(r.average), r.reviews]), [[F.BARBER, 4.5, 2]]);
  await expectCode(as(db, F.CUST_M, 'select admin_set_review_hidden($1, true)', [id]), 'forbidden');
  await as(db, F.ADMIN, 'select admin_set_review_hidden($1, true)', [id]);
  assert.deepEqual((await summary()).map((r) => [Number(r.average), r.reviews]), [[4, 1]]);
  assert.ok(!(await publicReviews()).some((r) => r.review_id === id));
  assert.ok((await as(db, F.OWNER, 'select * from owner_reviews($1)', [F.BARBER])).rows.some((r) => r.review_id === id && r.hidden));
  assert.ok((await as(db, F.ADMIN, 'select * from admin_reviews(true)')).rows.some((r) => r.review_id === id));
  await expectCode(as(db, F.CUST_M, 'select * from owner_reviews($1)', [F.BARBER]), 'forbidden');
  await expectCode(as(db, F.CUST_M, 'select * from admin_reviews()'), 'forbidden');
});

test('the owner replies publicly; staff and other owners cannot', async () => {
  const id = (await publicReviews())[0].review_id;
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  await expectCode(as(db, F.STAFF_USER, 'select reply_to_review($1, $2)', [id, 'شكرًا']), 'forbidden');
  await expectCode(as(db, F.OWNER2, 'select reply_to_review($1, $2)', [id, 'شكرًا']), 'forbidden');
  await expectCode(as(db, F.OWNER, 'select reply_to_review($1, $2)', [id, '   ']), 'invalid');
  await as(db, F.OWNER, 'select reply_to_review($1, $2)', [id, ' شكرًا لزيارتك ']);
  assert.equal((await publicReviews()).find((r) => r.review_id === id).reply, 'شكرًا لزيارتك');
  assert.ok((await as(db, F.STAFF_USER, 'select * from owner_reviews($1)', [F.BARBER])).rows.length >= 1);
  await db.query('update staff set profile_id = null where id = $1', [F.S1]);
});

test('clients cannot touch the reviews table directly', async () => {
  for (const uid of [null, F.CUST_M, F.OWNER]) {
    await assert.rejects(as(db, uid, 'select * from reviews'), /permission denied/);
  }
});

test('completing a visit asks for a review two hours later, unless it was reviewed', async () => {
  const b = await book({ status: 'confirmed', start: `now() - interval '1 hour'` });
  await db.query(`update bookings set status = 'completed' where id = $1`, [b]);
  const n = (await db.query(`select id, send_after from notifications where booking_id = $1 and kind = 'review_request'`, [b])).rows;
  assert.equal(n.length, 1);
  const delay = (new Date(n[0].send_after).getTime() - Date.now()) / 60_000;
  assert.ok(delay > 110 && delay < 130, String(delay));
  const text = async () => (await db.query('select * from _notif_text($1, now())', [n[0].id])).rows[0];
  assert.equal(bare((await text()).body), 'كيف كانت زيارتك لدى Barber؟ شاركنا تقييمك.');
  assert.equal((await text()).open, `/booking/${b}`);
  await submit(F.CUST_M, b, 5);
  assert.equal(await text(), undefined);
});

test("deleting an account deletes that person's reviews", async () => {
  assert.ok((await db.query('select count(*)::int n from reviews where author_id = $1', [F.CUST_M])).rows[0].n > 0);
  await as(db, F.CUST_M, 'select delete_my_account()');
  assert.equal((await db.query('select count(*)::int n from reviews where author_id = $1', [F.CUST_M])).rows[0].n, 0);
});

test("an owner or linked staff member cannot review their own business", async () => {
  const own = await book({ by: F.OWNER, start: `now() - interval '4 days'` });
  await expectCode(submit(F.OWNER, own, 5), 'not_reviewable');
  assert.ok(!(await as(db, F.OWNER, 'select my_reviewable_bookings() id')).rows.some((r) => r.id === own));
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S2]);
  const staffVisit = await book({ by: F.STAFF_USER, start: `now() - interval '5 days'` });
  await expectCode(submit(F.STAFF_USER, staffVisit, 5), 'not_reviewable');
  await db.query('update staff set profile_id = null where id = $1', [F.S2]);
});

test('compound first names stay whole; any whitespace separates names', async () => {
  const first = async (s) => (await db.query('select _first_name($1) n', [s])).rows[0].n;
  assert.equal(await first('عبد الرحمن القحطاني'), 'عبد الرحمن');
  assert.equal(await first('أبو بكر الصديق'), 'أبو بكر');
  assert.equal(await first('سارة\tالعتيبي'), 'سارة');
  assert.equal(await first('  نورة  '), 'نورة');
  assert.equal(await first(''), '');
  assert.equal(await first(null), '');
});
