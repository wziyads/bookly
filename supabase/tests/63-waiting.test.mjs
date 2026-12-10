import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 57 (0069): a customer who finds a day full asks to be told when a time opens on it. The job tells everyone waiting
// for that choice once, and nothing is held for anyone. No client function returns another person's request or a count.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const call = (who, sql, p = []) => as(db, who, sql, p);

let nextUser = 5000;
async function user(name) {
  const id = uid(nextUser++);
  await db.query('insert into auth.users (id) values ($1)', [id]);
  await db.query(`update profiles set full_name = $2, gender = 'male', locale = 'ar' where id = $1`, [id, name]);
  return id;
}
const REP = await user('Waiter One');
const REP2 = await user('Waiter Two');
const REP3 = await user('Waiter Three');
await db.query(`update businesses set name_en = 'Barber Shop' where id = $1`, [F.BARBER]);
await db.query(`update services set name_en = 'Haircut EN' where id = $1`, [F.HAIRCUT]);

// The fixture's Sundays: S1 works 09:00-12:30 and 16:00-01:00 (past midnight), S2 works 16:00-22:00.
const SUN = '2030-01-06';
const plus = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const sunday = n => plus(SUN, 7 * n);
const at = (day, hm) => new Date(ry(`${day} ${hm}`));
// The fixture has prayer times for three days only, and a business that closes for prayer has no times on a day without them.
await db.query(`insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha)
  select $1, d::date, ((d + time '05:30') at time zone 'Asia/Riyadh'), ((d + time '12:00') at time zone 'Asia/Riyadh'),
         ((d + time '15:00') at time zone 'Asia/Riyadh'), ((d + time '17:30') at time zone 'Asia/Riyadh'), ((d + time '19:00') at time zone 'Asia/Riyadh')
    from generate_series('2030-01-01'::date, '2031-01-31'::date, interval '1 day') d
   where not exists (select 1 from prayer_times p where p.city_id = $1 and p.day = d::date)`, [F.BURAYDAH]);

async function book(staff, day, from, to, o = {}) {
  const end = to.startsWith('+1 ') ? at(plus(day, 1), to.slice(3)) : at(day, to);
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source, booked_by, for_self,
       starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, 'P', 'male', 'app', $5, $6, $7, $8, $8, 30, 'confirmed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, staff, o.by ?? F.CUST_M, o.forSelf ?? true, at(day, from), end])).id;
}
// Every start of the fixture's Sunday is taken. A booking each shift: S1's morning, S1's evening past midnight, S2's evening.
async function fill(day, by) {
  return {
    s1am: await book(F.S1, day, '09:00', '12:30', { by }),
    s1pm: await book(F.S1, day, '16:00', '+1 01:00', { by }),
    s2: await book(F.S2, day, '16:00', '22:00', { by }),
  };
}
const cancel = ids => db.query(`update bookings set status = 'cancelled_by_customer', cancelled_at = now() where id = any($1)`, [ids]);
const state = async (day, o = {}) => (await one('select _day_state($1, $2, $3, $4, $5) s',
  [o.svc ?? F.HAIRCUT, day, o.g ?? 'male', o.staff ?? null, o.home ?? false])).s;
const wait = (who, day, o = {}) => call(who, 'select wait_for_day($1::uuid, $2::date, $3::gender, $4::uuid, $5::boolean, $6::boolean) as id',
  [o.svc === undefined ? F.HAIRCUT : o.svc, day, o.g === undefined ? 'male' : o.g, o.staff ?? null, o.home ?? false,
   o.forSelf === undefined ? true : o.forSelf]);
const waitId = async (who, day, o) => (await wait(who, day, o)).rows[0].id;
const run = async (limit) => (await one(limit ? 'select tell_waiting($1) n' : 'select tell_waiting() n', limit ? [limit] : [])).n;
const pushes = (user) => rows(`select id, user_id, channel, business_id, data from notifications where kind = 'waiting_open'
  ${user ? 'and user_id = $1' : ''} order by user_id, created_at`, user ? [user] : []);
const open = async () => (await rows('select count(*)::int n from waiting_days where told_at is null'))[0].n;
const text = async (nid, now = '2030-01-05T09:00:00Z') => (await rows('select title, body, open from _notif_text($1, $2)', [nid, now])).map(r => ({ ...r, body: bare(r.body) }));
const today = async () => (await one(`select (now() at time zone 'Asia/Riyadh')::date::text d`)).d;

beforeEach(async () => {
  await db.exec(`delete from notifications; delete from push_messages; delete from waiting_days; delete from bookings;
    delete from time_off; delete from shift_overrides;`);
  await db.query('update businesses set max_days_ahead = 36500, status = $2, status_note = $3 where id = $1', [F.BARBER, 'approved', '']);
  await db.query('update services set active = true where id = $1', [F.HAIRCUT]);
  await db.query('update staff set active = true where id in ($1, $2)', [F.S1, F.S2]);
  await db.query(`update profiles set locale = 'ar' where id = any($1)`, [[REP, REP2, REP3]]);
});

// ---------------------------------------------------------------- the state of a day
test('open on a day with free times; full when bookings take every one; a chosen staff member counts alone', async () => {
  assert.equal(await state(SUN), 'open');
  const ids = await fill(SUN);
  assert.equal(await state(SUN), 'full');
  assert.equal(await state(SUN, { staff: F.S1 }), 'full');
  await cancel([ids.s1am]);
  assert.equal(await state(SUN), 'open');
  assert.equal(await state(SUN, { staff: F.S1 }), 'open');
  assert.equal(await state(SUN, { staff: F.S2 }), 'full');
  // a no-show frees its time (0061)
  await db.query(`update bookings set status = 'no_show' where id = $1`, [ids.s2]);
  assert.equal(await state(SUN, { staff: F.S2 }), 'open');
});

test('full by rooms: the staff member is free and the only room is taken', async () => {
  const TM2 = (await one(`insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, 'TM2', 'male', false) returning id`,
    [F.SPA, F.SPA_M])).id;
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [TM2, F.MASSAGE_M]);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '10:00', '18:00')`, [TM2]);
  const asked = { svc: F.MASSAGE_M, staff: TM2 };
  assert.equal(await state(SUN, asked), 'open');
  await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, room_id, person_name, person_gender, source, booked_by,
       starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, 'P', 'male', 'app', $6, $7, $8, $8, 30, 'confirmed')`,
    [F.SPA, F.SPA_M, F.MASSAGE_M, F.TM, F.RM1, F.CUST_M, at(SUN, '10:00'), at(SUN, '18:00')]);
  assert.equal(await state(SUN, asked), 'full');
  await db.query('delete from bookings');
  await db.query('delete from staff where id = $1', [TM2]);
});

test('closed, never full: a day off, a holiday, hours over for today, too far ahead, the wrong section, a suspended business', async () => {
  // a day off: nobody works on a Tuesday
  assert.equal(await state(plus(SUN, 2)), 'closed');
  // a holiday: the whole business is off, bookings or not
  await fill(SUN);
  assert.equal(await state(SUN), 'full');
  await db.query(`insert into time_off (business_id, starts_at, ends_at) values ($1, $2, $3)`, [F.BARBER, at(SUN, '00:00'), at(plus(SUN, 1), '06:00')]);
  assert.equal(await state(SUN), 'closed');
  await db.query('delete from time_off');
  // hours over for today: the shifts of yesterday and today are over before they begin
  const t = await today();
  const y = new Date(Date.parse(t) - 86400000).toISOString().slice(0, 10);
  for (const s of [F.S1, F.S2]) {
    for (const d of [y, t]) await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time) values ($1, $2, '00:00', '00:01')`, [s, d]);
  }
  assert.equal(await state(t), 'closed');
  await db.query('delete from shift_overrides');
  // too far ahead
  await db.query('update businesses set max_days_ahead = 3 where id = $1', [F.BARBER]);
  assert.equal(await state(SUN), 'closed');
  await db.query('update businesses set max_days_ahead = 36500 where id = $1', [F.BARBER]);
  assert.equal(await state(SUN), 'full');
  // the wrong section: a woman asking for the men's section
  assert.equal(await state(SUN, { g: 'female' }), 'closed');
  // a suspended business
  await db.query(`update businesses set status = 'suspended', status_note = 'x' where id = $1`, [F.BARBER]);
  assert.equal(await state(SUN), 'closed');
  // a service that does not exist
  assert.equal(await state(SUN, { svc: uid(999999) }), 'closed');
});

test('a shift past midnight: the day after it is open, and full when the booking is in that night', async () => {
  const mon = plus(SUN, 1);
  assert.equal(await state(mon), 'open'); // S1's Sunday shift runs until 01:00
  await book(F.S1, mon, '00:00', '01:00');
  assert.equal(await state(mon), 'full');
  assert.equal(await state(SUN), 'open');
});

test('over a fortnight, open exactly when slots_on_date returns a row', async () => {
  await fill(SUN);                                         // a full Sunday
  await book(F.S1, sunday(1), '09:00', '12:30');           // a Sunday with the evening free
  await book(F.S1, plus(SUN, 5), '09:00', '14:00');        // the Friday of S1 alone, taken
  await db.query(`insert into time_off (business_id, starts_at, ends_at) values ($1, $2, $3)`, [F.BARBER, at(plus(SUN, 4), '00:00'), at(plus(SUN, 5), '00:00')]);
  const seen = { open: 0, other: 0 };
  for (let i = 0; i < 14; i++) {
    const d = plus(SUN, i);
    for (const staff of [null, F.S1, F.S2]) {
      const has = (await one('select count(*)::int n from slots_on_date($1, $2, $3, $4, false)', [F.HAIRCUT, d, 'male', staff])).n > 0;
      const s = await state(d, { staff });
      assert.equal(s === 'open', has, `${d} ${staff}: ${s}`);
      seen[has ? 'open' : 'other']++;
    }
  }
  assert.ok(seen.open > 3 && seen.other > 3, JSON.stringify(seen));
});

// ---------------------------------------------------------------- asking
test('a visitor is refused; the errors', async () => {
  await fill(SUN);
  await expectVisitorRefused(wait(null, SUN));
  await expectCode(wait(REP, SUN, { svc: null }), 'invalid');
  await expectCode(wait(REP, null), 'invalid');
  await expectCode(wait(REP, SUN, { g: null }), 'invalid');
  await expectCode(wait(REP, SUN, { forSelf: null }), 'invalid');
  await expectCode(wait(REP, SUN, { svc: uid(999999) }), 'invalid');
  await expectCode(wait(REP, SUN, { staff: F.TM }), 'invalid'); // a staff member who does not offer the service
  await expectCode(wait(REP, sunday(1)), 'times_open');
  await expectCode(wait(REP, plus(SUN, 2)), 'not_full');
  await expectCode(wait(REP, SUN, { g: 'female' }), 'not_full');
  assert.equal(await open(), 0);
});

test('the same request twice is one; another choice is another request', async () => {
  await fill(SUN);
  const a = await waitId(REP, SUN);
  assert.equal(await waitId(REP, SUN), a);
  assert.deepEqual(await rows('select user_id, service_id, staff_id, day::text, person_gender::text g, at_home, for_self, told_at, checked_at from waiting_days'),
    [{ user_id: REP, service_id: F.HAIRCUT, staff_id: null, day: SUN, g: 'male', at_home: false, for_self: true, told_at: null, checked_at: null }]);
  assert.notEqual(await waitId(REP, SUN, { forSelf: false }), a);
  assert.notEqual(await waitId(REP, SUN, { staff: F.S2 }), a);
  assert.notEqual(await waitId(REP2, SUN), a);
  assert.equal(await open(), 4);
});

test('the eleventh open day is refused; a repeat, and days that are over, do not count', async () => {
  await fill(SUN);
  const ins = (day, user = REP) => db.query(
    `insert into waiting_days (user_id, service_id, day, person_gender) values ($1, $2, $3, 'male')`, [user, F.HAIRCUT, day]);
  for (let i = 1; i <= 10; i++) await ins(sunday(i));
  await expectCode(wait(REP, SUN), 'too_many_waiting');
  await wait(REP, sunday(3)); // a repeat of an open one still answers
  await wait(REP2, SUN);      // someone else is not held back
  await db.query(`update waiting_days set day = '2020-01-05' where user_id = $1 and day = $2`, [REP, sunday(1)]);
  await wait(REP, SUN);
  assert.equal((await rows('select 1 from waiting_days where user_id = $1 and told_at is null and day >= $2', [REP, SUN])).length, 10);
});

test('asking again after being told is a new request, and the told one goes', async () => {
  const ids = await fill(SUN);
  const first = await waitId(REP, SUN);
  await cancel([ids.s2]);
  assert.equal(await run(), 1);
  assert.equal((await one('select told_at is not null as told from waiting_days where id = $1', [first])).told, true);
  await book(F.S2, SUN, '16:00', '22:00'); // taken again
  const second = await waitId(REP, SUN);
  assert.notEqual(second, first);
  assert.deepEqual(await rows('select id, told_at from waiting_days'), [{ id: second, told_at: null }]);
});

// ---------------------------------------------------------------- the job
test('nothing while the day is full; after a cancellation each person waiting is told once, and a second run tells nobody', async () => {
  const ids = await fill(SUN);
  await waitId(REP, SUN);
  await waitId(REP2, SUN);
  await waitId(REP3, SUN, { forSelf: false });
  assert.equal(await run(), 0);
  assert.deepEqual(await pushes(), []);
  assert.equal(await open(), 3);
  assert.equal((await one('select count(*)::int n from waiting_days where checked_at is not null')).n, 3);
  await cancel([ids.s2]);
  assert.equal(await run(), 3);
  const got = await pushes();
  assert.deepEqual(got.map(p => p.user_id).sort(), [REP, REP2, REP3].sort());
  for (const p of got) {
    assert.equal(p.channel, 'push');
    assert.equal(p.business_id, F.BARBER);
    assert.deepEqual(Object.keys(p.data), ['waiting']);
    assert.equal((await one('select user_id from waiting_days where id = $1', [p.data.waiting])).user_id, p.user_id);
  }
  assert.equal(await open(), 0);
  assert.equal(await run(), 0);
  assert.equal((await pushes()).length, 3);
});

test('a chosen staff member is told only when that one has a time', async () => {
  const ids = await fill(SUN);
  await waitId(REP, SUN, { staff: F.S2 });
  await waitId(REP2, SUN);
  await cancel([ids.s1am, ids.s1pm]);
  assert.equal(await run(), 1);
  assert.deepEqual((await pushes()).map(p => p.user_id), [REP2]);
  await cancel([ids.s2]);
  assert.equal(await run(), 1);
  assert.deepEqual((await pushes()).map(p => p.user_id).sort(), [REP, REP2].sort());
});

test('someone who booked it meanwhile is not told, and the request goes; a guest booking does not count', async () => {
  const ids = await fill(SUN, REP);          // REP holds the three bookings, for themselves
  await waitId(REP, SUN);
  await waitId(REP2, SUN);
  await db.query('update bookings set for_self = false where id = $1', [ids.s2]);
  await waitId(REP, SUN, { forSelf: false }); // asking for a guest too: held by the s2 booking, not by the others
  await cancel([ids.s2]);
  assert.equal(await run(), 2);
  assert.deepEqual((await pushes()).map(p => p.user_id).sort(), [REP, REP2].sort());
  const left = await rows('select user_id, for_self from waiting_days order by user_id, for_self');
  assert.deepEqual(left, [{ user_id: REP, for_self: false }, { user_id: REP2, for_self: true }]);
});

test('days that are over are removed, told or not', async () => {
  await db.query(`insert into waiting_days (user_id, service_id, day, person_gender, told_at) values ($1, $2, '2020-01-05', 'male', now())`, [REP, F.HAIRCUT]);
  await db.query(`insert into waiting_days (user_id, service_id, day, person_gender) values ($1, $2, '2020-01-05', 'male')`, [REP2, F.HAIRCUT]);
  await db.query(`insert into waiting_days (user_id, service_id, day, person_gender) values ($1, $2, $3, 'male')`, [REP, F.HAIRCUT, SUN]);
  await run();
  assert.deepEqual(await rows('select day::text from waiting_days'), [{ day: SUN }]);
});

test('the limit takes turns: the choice looked at longest ago comes first', async () => {
  const days = [sunday(0), sunday(1), sunday(2)];
  for (const d of days) { await fill(d); await waitId(REP, d); }
  const checked = async () => (await rows('select day::text from waiting_days where checked_at is not null order by day')).map(r => r.day);
  await run(1);
  assert.deepEqual(await checked(), [days[0]]);
  await run(1);
  assert.deepEqual(await checked(), [days[0], days[1]]);
  await run(1);
  assert.deepEqual(await checked(), days);
  // a fourth run starts again with the oldest, and a new request (never looked at) goes before it
  const before = (await one('select clock_timestamp() t')).t;
  await fill(sunday(3));
  await waitId(REP2, sunday(3));
  await run(1);
  assert.deepEqual((await rows('select day::text from waiting_days where checked_at > $1 order by day', [before])).map(r => r.day), [sunday(3)]);
  await run(1);
  assert.deepEqual((await rows('select day::text from waiting_days where checked_at > $1 order by day', [before])).map(r => r.day), [days[0], sunday(3)]);
});

/** _queue fails for one person. Returns what puts it back. */
async function brokenQueueFor(user) {
  const def = (await one(`select pg_get_functiondef('_queue(notification_kind, text, uuid, text, uuid, uuid, timestamptz, jsonb)'::regprocedure) d`)).d;
  await db.exec(`create or replace function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
      p_business uuid, p_after timestamptz, p_data jsonb default '{}') returns void
    language plpgsql security definer set search_path = public as $$
    begin if p_user = '${user}' then raise exception 'queue is down'; end if;
      insert into notifications (kind, channel, user_id, business_id, data) values (p_kind, p_channel, p_user, p_business, p_data); end $$`);
  return () => db.exec(def);
}

test('a day that cannot be worked out does not stop the next; it is looked at again later', async () => {
  const a = await fill(sunday(0));
  const b = await fill(sunday(1));
  await waitId(REP, sunday(0));
  await waitId(REP2, sunday(1));
  await cancel([a.s2, b.s2]);
  const def = (await one(`select pg_get_functiondef('_day_state(uuid, date, gender, uuid, boolean)'::regprocedure) d`)).d;
  await db.exec(`create or replace function _day_state(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid, p_at_home boolean)
    returns text language plpgsql stable security definer set search_path = public as $$
    begin if p_day = '${sunday(0)}' then raise exception 'this day fails'; end if; return 'open'; end $$`);
  try {
    assert.equal(await run(), 1);
  } finally {
    await db.exec(def);
  }
  assert.deepEqual((await pushes()).map(p => p.user_id), [REP2]);
  assert.equal((await one('select count(*)::int n from waiting_days where told_at is null and checked_at is not null')).n, 1); // at the back of the line
  assert.equal(await run(), 1);
  assert.deepEqual((await pushes(REP)).length, 1);
});

test('a second run at the same time does nothing: the job takes a lock that is not waited for', async () => {
  const def = (await one(`select pg_get_functiondef('tell_waiting(int)'::regprocedure) d`)).d.replace(/--.*$/gm, '');
  assert.match(def, /if not pg_try_advisory_xact_lock\(/);
});

test('it works the days out before it changes a row, so nobody\'s "stop" waits for the whole run', async () => {
  const def = (await one(`select pg_get_functiondef('tell_waiting(int)'::regprocedure) d`)).d.replace(/--.*$/gm, '');
  const first = def.search(/(update|delete from|insert into) waiting_days/);
  assert.ok(first > 0 && def.lastIndexOf('_day_state(') < first);
});

test('one person who cannot be told does not stop the others waiting for the same day', async () => {
  const a = await fill(sunday(0));
  await waitId(REP, sunday(0));
  await waitId(REP2, sunday(0));
  await cancel([a.s2]);
  const restore = await brokenQueueFor(REP);
  try {
    assert.equal(await run(), 1);
  } finally {
    await restore();
  }
  assert.deepEqual((await pushes()).map(p => p.user_id), [REP2]);
  assert.equal(await run(), 1);
  assert.deepEqual((await pushes()).map(p => p.user_id).sort(), [REP, REP2].sort());
});

test('one run over forty full days', async () => {
  const waiters = [REP, REP2, REP3, await user('Waiter Four')]; // ten days at most for each
  for (let i = 0; i < 40; i++) {
    const d = sunday(i);
    await fill(d);
    await waitId(waiters[Math.floor(i / 10)], d);
  }
  const t0 = Date.now();
  assert.equal(await run(40), 0);
  const ms = Date.now() - t0;
  console.log(`tell_waiting(40) over 40 full days: ${ms} ms`);
  assert.equal((await one('select count(*)::int n from waiting_days where checked_at is not null')).n, 40);
  assert.ok(ms < 120000);
});

// ---------------------------------------------------------------- the push
test('the push text in both languages, and the path', async () => {
  const ids = await fill(SUN);
  const w = await waitId(REP, SUN);
  await cancel([ids.s2]);
  await run();
  const nid = (await pushes(REP))[0].id;
  assert.deepEqual(await text(nid), [{
    title: 'توفّر موعد', body: 'توفّر موعد لدى Barber: Haircut، غدًا. الموعد لمن يحجزه أولًا.', open: `/waiting/${w}` }]);
  await db.query(`update profiles set locale = 'en' where id = $1`, [REP]);
  assert.deepEqual(await text(nid), [{
    title: 'A time opened', body: 'A time opened at Barber Shop: Haircut EN, Tomorrow. It goes to whoever books first.', open: `/waiting/${w}` }]);
  assert.match((await text(nid))[0].open, /^\/[A-Za-z0-9/_-]*$/);
});

test('not rendered once stopped, over, suspended, or for someone else', async () => {
  const ids = await fill(SUN);
  const w = await waitId(REP, SUN);
  await cancel([ids.s2]);
  await run();
  const nid = (await pushes(REP))[0].id;
  assert.equal((await text(nid)).length, 1);
  assert.equal((await text(nid, '2030-01-06T20:00:00Z')).length, 1); // the day itself, until it is over
  assert.deepEqual(await text(nid, '2030-01-07T00:00:00Z'), []);      // 03:00 on the 7th in Riyadh
  await db.query(`update businesses set status = 'suspended', status_note = 'x' where id = $1`, [F.BARBER]);
  assert.deepEqual(await text(nid), []);
  await db.query(`update businesses set status = 'approved', status_note = '' where id = $1`, [F.BARBER]);
  assert.equal((await text(nid)).length, 1);
  await db.query('update notifications set user_id = $2 where id = $1', [nid, REP2]);
  assert.deepEqual(await text(nid), []);
  await db.query('update notifications set user_id = $2 where id = $1', [nid, REP]);
  await call(REP, 'select stop_waiting($1)', [w]);
  assert.deepEqual(await text(nid), []);
});

test('_notif_when starts with _notif_day, for the same day, in both languages', async () => {
  const now = '2030-01-05T09:00:00Z';
  for (const day of ['2030-01-05', '2030-01-06', '2030-01-08', '2030-01-20', '2030-12-30', '2031-02-03', '2032-06-15']) {
    for (const loc of ['ar', 'en']) {
      const r = await one(`select _notif_day($1::date, $2, $3::timestamptz) d,
        _notif_when(($1::date + time '12:00') at time zone 'Asia/Riyadh', $2, $3::timestamptz) w`, [day, loc, now]);
      assert.ok(r.d.length > 0 && r.w.startsWith(r.d), `${day} ${loc}: ${r.d} / ${r.w}`);
    }
  }
});

// ---------------------------------------------------------------- my_waiting and stop_waiting
test('my_waiting: only one\'s own, the soonest day first, with the names; stop_waiting only removes one\'s own', async () => {
  await fill(sunday(0));
  await fill(sunday(1));
  const late = await waitId(REP, sunday(1));
  const soon = await waitId(REP, sunday(0), { staff: F.S2 });
  const others = await waitId(REP2, sunday(0));
  const got = (await call(REP, 'select * from my_waiting()')).rows;
  assert.deepEqual(Object.keys(got[0]), ['id', 'business_id', 'business_name_ar', 'business_name_en', 'service_id', 'service_name_ar',
    'service_name_en', 'staff_id', 'staff_name', 'day', 'person_gender', 'at_home', 'for_self', 'told']);
  assert.deepEqual(got.map(r => r.id), [soon, late]);
  assert.deepEqual(got.map(r => r.staff_name), ['S2', null]);
  assert.equal(got[0].business_name_en, 'Barber Shop');
  assert.equal(got[0].service_name_ar, 'Haircut');
  assert.equal(got[0].told, false);
  // someone else's request is not theirs to stop, and stopping a missing one does nothing
  await call(REP, 'select stop_waiting($1)', [others]);
  await call(REP, 'select stop_waiting($1)', [uid(999999)]);
  assert.equal((await one('select count(*)::int n from waiting_days where id = $1', [others])).n, 1);
  await call(REP, 'select stop_waiting($1)', [soon]);
  assert.deepEqual((await call(REP, 'select * from my_waiting()')).rows.map(r => r.id), [late]);
  assert.deepEqual((await call(REP2, 'select * from my_waiting()')).rows.map(r => r.id), [others]);
  await expectVisitorRefused(call(null, 'select * from my_waiting()'));
  await expectVisitorRefused(call(null, 'select stop_waiting($1)', [late]));
});

test('my_waiting: from today on, an approved business, an active service and staff member, and not once booked', async () => {
  const ids = await fill(SUN, REP);
  const id = await waitId(REP, SUN, { staff: F.S1 });
  const mine = async () => (await call(REP, 'select * from my_waiting()')).rows.map(r => r.id);
  // booked by the person themselves: gone; the same for a guest is another matter
  assert.deepEqual(await mine(), []);
  await db.query('update bookings set booked_by = $1 where booked_by = $2', [F.CUST_M, REP]);
  assert.deepEqual(await mine(), [id]);
  await db.query('update bookings set booked_by = $1, for_self = false where id = $2', [REP, ids.s1am]);
  assert.deepEqual(await mine(), [id]);
  await db.query('update bookings set for_self = true where id = $1', [ids.s1am]);
  assert.deepEqual(await mine(), []);
  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [ids.s1am]);
  assert.deepEqual(await mine(), [id]);
  // told rows show, as told
  await db.query('update waiting_days set told_at = now() where id = $1', [id]);
  assert.equal((await call(REP, 'select told from my_waiting()')).rows[0].told, true);
  await db.query('update waiting_days set told_at = null where id = $1', [id]);
  for (const [sql, back] of [
    [`update staff set active = false where id = '${F.S1}'`, `update staff set active = true where id = '${F.S1}'`],
    [`update services set active = false where id = '${F.HAIRCUT}'`, `update services set active = true where id = '${F.HAIRCUT}'`],
    [`update businesses set status = 'suspended', status_note = 'x' where id = '${F.BARBER}'`,
     `update businesses set status = 'approved', status_note = '' where id = '${F.BARBER}'`],
  ]) {
    await db.exec(sql);
    assert.deepEqual(await mine(), [], sql);
    await db.exec(back);
    assert.deepEqual(await mine(), [id], back);
  }
  // today is listed, yesterday is not
  const t = await today();
  const y = new Date(Date.parse(t) - 86400000).toISOString().slice(0, 10);
  await db.query(`insert into waiting_days (user_id, service_id, day, person_gender) values ($1, $2, $3, 'male'), ($1, $2, $4, 'male')`, [REP, F.HAIRCUT, y, t]);
  assert.deepEqual((await call(REP, 'select day::text from my_waiting()')).rows.map(r => r.day), [t, SUN]);
});

test('deleting the account removes the requests', async () => {
  const GONE = await user('Gone Waiter');
  await fill(SUN);
  await waitId(GONE, SUN);
  await waitId(REP, SUN);
  await call(GONE, 'select delete_my_account()');
  assert.deepEqual(await rows('select user_id from waiting_days'), [{ user_id: REP }]);
});

test('a staff member that goes takes the requests with it', async () => {
  const S3 = (await one(`insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, 'S3', 'male', false) returning id`,
    [F.BARBER, F.BARBER_SECTION])).id;
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [S3, F.HAIRCUT]);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '09:00', '12:30')`, [S3]);
  await book(S3, SUN, '09:00', '12:30');
  await fill(SUN);
  await waitId(REP, SUN, { staff: S3 });
  assert.equal(await open(), 1);
  await db.query('delete from bookings');
  await db.query('delete from staff where id = $1', [S3]);
  assert.equal(await open(), 0);
});

// ---------------------------------------------------------------- privileges, and who is named
test('the table is closed to clients', async () => {
  const r = await one(`select has_table_privilege('anon', 'waiting_days', 'select') a,
    has_table_privilege('authenticated', 'waiting_days', 'select') u,
    has_table_privilege('authenticated', 'waiting_days', 'insert') i, c.relrowsecurity rls
    from pg_class c where c.relname = 'waiting_days'`);
  assert.deepEqual(r, { a: false, u: false, i: false, rls: true });
  await assert.rejects(call(REP, 'select * from waiting_days'), /permission denied/);
});

test('who may call what', async () => {
  const may = async sig => await one(`select has_function_privilege('anon', $1, 'execute') a, has_function_privilege('authenticated', $1, 'execute') u`, [sig]);
  assert.deepEqual(await may('day_is_full(uuid, date, gender, uuid, boolean)'), { a: true, u: true });
  for (const sig of ['wait_for_day(uuid, date, gender, uuid, boolean, boolean)', 'stop_waiting(uuid)', 'my_waiting()']) {
    assert.deepEqual(await may(sig), { a: false, u: true }, sig);
  }
  for (const sig of ['_day_state(uuid, date, gender, uuid, boolean)', '_notif_day(date, text, timestamptz)',
    '_waiting_booked(uuid, uuid, date, boolean)', 'tell_waiting(int)']) {
    assert.deepEqual(await may(sig), { a: false, u: false }, sig);
  }
});

test('day_is_full: true only for a full day, for a visitor too', async () => {
  const ask = (who, day, args = [null, false]) => call(who, 'select day_is_full($1, $2, $3, $4, $5) as full', [F.HAIRCUT, day, 'male', ...args]);
  assert.equal((await ask(null, SUN)).rows[0].full, false);
  await fill(SUN);
  assert.equal((await ask(null, SUN)).rows[0].full, true);
  assert.equal((await ask(REP, SUN)).rows[0].full, true);
  assert.equal((await ask(REP, SUN, [F.S1, false])).rows[0].full, true);
  assert.equal((await ask(REP, plus(SUN, 2))).rows[0].full, false); // closed is not full
  assert.equal((await ask(REP, sunday(1))).rows[0].full, false); // open
  assert.equal((await call(null, 'select day_is_full(null, null, null) as full')).rows[0].full, false);
});

test('no client function returns another person\'s request or a count', async () => {
  await fill(SUN);
  await waitId(REP, SUN);
  await waitId(REP2, SUN);
  const got = (await call(REP, 'select * from my_waiting()')).rows;
  assert.equal(got.length, 1);
  for (const r of got) {
    assert.deepEqual(Object.keys(r).filter(k => /user|profile|count|waiting/.test(k)), []);
    assert.ok(!JSON.stringify(r).includes(REP2));
  }
  assert.equal((await one(`select pg_get_function_result('wait_for_day(uuid, date, gender, uuid, boolean, boolean)'::regprocedure) r`)).r, 'uuid');
  assert.equal((await one(`select pg_get_function_result('stop_waiting(uuid)'::regprocedure) r`)).r, 'void');
  assert.equal((await one(`select pg_get_function_result('day_is_full(uuid, date, gender, uuid, boolean)'::regprocedure) r`)).r, 'boolean');
});
