import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 22 (0046): a racing duplicate review says already_reviewed; no review request after the 30-day window or for a
// business that is not approved.
const db = await makeDb();
const F = await seedFixture(db);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];

let n = 0;
async function book(start) {
  start ??= `now() - interval '${2 + n++} days'`;
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer', '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes',
       ${start} + interval '30 minutes', 40, 'completed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M])).id;
}
const submit = (booking, rating = 5) => as(db, F.CUST_M, 'select submit_review($1, $2) as id', [booking, rating]);
const request = async booking => (await one(
  `insert into notifications (kind, channel, user_id, booking_id, business_id, send_after)
   values ('review_request', 'push', $1, $2, $3, now()) returning id`, [F.CUST_M, booking, F.BARBER])).id;
const text = async (id, now = 'now()') => (await db.query(`select title, body, open from _notif_text($1, ${now})`, [id])).rows;

test('a review that is already there says already_reviewed', async () => {
  const b = await book();
  await submit(b);
  await expectCode(submit(b), 'already_reviewed');
});

test('a second insert that collides on the unique key says already_reviewed (the exception handler itself)', async () => {
  // submit_review checks for a review before it inserts, so the check passes here. A BEFORE INSERT trigger then slips in
  // the competing row (as a concurrent call would) just ahead of the function's own insert, which hits the unique key.
  const b = await book();
  await db.exec(`
    create function _race() returns trigger language plpgsql as $$
    begin
      if pg_trigger_depth() = 1 then
        insert into reviews (booking_id, business_id, author_id, rating, body) values (new.booking_id, new.business_id, new.author_id, 4, '');
      end if;
      return new;
    end $$;
    create trigger _race before insert on reviews for each row execute function _race();`);
  try {
    await expectCode(submit(b), 'already_reviewed');
  } finally {
    await db.exec('drop trigger _race on reviews; drop function _race()');
  }
  // the failed call rolled back, competing row included
  assert.equal((await one('select count(*)::int n from reviews where booking_id = $1', [b])).n, 0);
});

test('a review request inside the window renders as before', async () => {
  const id = await request(await book());
  const [r] = await text(id);
  assert.equal(r.title, 'قيّم زيارتك');
  assert.match(r.body, /^كيف كانت زيارتك لدى /);
  assert.match(r.open, /^\/booking\//);
});

test('a review request for a visit that ended over 30 days ago renders nothing', async () => {
  const b = await book(`now() - interval '31 days'`);
  const id = await request(b);
  assert.equal((await text(id)).length, 0);
  assert.equal((await text(id, `now() - interval '2 days'`)).length, 1); // inside the window at that time
});

test('a review request for a suspended business renders nothing', async () => {
  const id = await request(await book());
  await db.query(`update businesses set status = 'suspended' where id = $1`, [F.BARBER]);
  try {
    assert.equal((await text(id)).length, 0);
  } finally {
    await db.query(`update businesses set status = 'approved' where id = $1`, [F.BARBER]);
  }
  assert.equal((await text(id)).length, 1);
});
