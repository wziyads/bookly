import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 54 (0065, 0066): an owner closes a business for good (close_business); it leaves search, takes nothing new, cannot
// be edited or reopened; its upcoming bookings are cancelled and each customer told once. The owner can then delete the
// account: the closed business stays by name only in its customers' records.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const call = (who, sql, p = []) => as(db, who, sql, p);
const close = (who, biz) => call(who, 'select close_business($1) as n', [biz]);
const summary = async (who, biz) => (await call(who, 'select * from closing_summary($1)', [biz])).rows[0];

let nextUser = 1000;
async function user(name, phone = null) {
  const id = uid(nextUser++);
  await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, case when $2::text is null then null else now() end)', [id, phone]);
  await db.query(`update profiles set full_name = $2, gender = 'male' where id = $1`, [id, name]);
  if (phone) await db.query('update profiles set phone = $2 where id = $1', [id, phone]);
  return id;
}
const CUST1 = await user('Customer One', '+966500001001');
const CUST2 = await user('Customer Two', '+966500001002');
const CUST3 = await user('Customer Three', '+966500001003');

let nextSlot = 0;
const future = () => new Date(Date.UTC(2030, 0, 1) + (nextSlot++) * 3 * 3600000);
const past = () => new Date(Date.now() - (3 + nextSlot++) * 3600000 * 5);

// A barber shop with its own owner, staff member, service and shifts (Sundays and every other day).
async function shop({ status = 'approved', phone = '+966555000111', owner = null } = {}) {
  const o = owner ?? await user('Shop Owner');
  const biz = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, lat, lng, phone,
       closes_for_prayer, slot_interval_min, min_notice_min, max_days_ahead)
     values ($1, 'barber', 'صالون الإغلاق', 'Closing Salon', $2, '1010000321', 'men', $3, 26.3, 43.9, $4, false, 30, 0, 36500)
     returning id`, [o, F.BURAYDAH, status, phone])).id;
  const section = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [biz])).id;
  const staff = (await one(
    `insert into staff (business_id, section_id, name, gender, phone) values ($1, $2, 'Sami', 'male', '0500000777') returning id`,
    [biz, section])).id;
  const service = (await one(
    `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'قص', 30, 40) returning id`,
    [biz, section])).id;
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [staff, service]);
  for (let d = 0; d < 7; d++) {
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, '08:00', '22:00')`, [staff, d]);
  }
  return { owner: o, biz, section, staff, service };
}

async function book(s, { at = future(), status = 'confirmed', by = CUST1, forSelf = true, name = 'Customer One',
  phone = '+966500001001', source = 'app', group = null, notes = '', home = false, minutes = 30 } = {}) {
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status, group_id, notes, at_home, home_lat, home_lng, home_address)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', $9, $10, $11, $11, 40, $12, $13, $14, $15, $16, $16, $17) returning id`,
    [s.biz, s.section, s.service, s.staff, by, forSelf, name, phone, source, at, new Date(at.getTime() + minutes * 60000),
     status, group, notes, home, home ? 26.4 : null, home ? 'حي النخيل' : null])).id;
}
const statusOf = async id => (await one('select status::text s from bookings where id = $1', [id])).s;
const told = async (booking, channel) => (await rows(
  `select user_id, phone from notifications where booking_id = $1 and kind = 'cancelled_by_business' and channel = $2`, [booking, channel]));

// ---- a venue with one session, to hold hall bookings
async function venue() {
  const o = await user('Hall Owner');
  const biz = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status, venue_type, max_days_ahead,
       slot_interval_min, min_notice_min, closes_for_prayer, phone)
     values ($1, 'venue', 'قاعة الإغلاق', $2, '1010000322', 'both', 'approved', 'hall', 36500, 30, 0, false, '+966555000222') returning id`,
    [o, F.BURAYDAH])).id;
  const sec = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [biz])).id;
  await call(o, 'select save_venue_section($1, 300)', [sec]);
  const session = (await call(o, 'select save_venue_session($1, $2, $3, $4, $5) as id', [biz, 'سهرة', 'Evening', '19:00', '02:00'])).rows[0].id;
  await call(o, 'select save_venue_prices($1, $2, $3, $4)', [session, sec, 5000, 8000]);
  return { owner: o, biz, session, section: sec };
}
let hallDay = 0;
async function hall(v, { status = 'confirmed', by = CUST1, phone = '+966500001001', notes = '', start = null } = {}) {
  const at = start ?? new Date(Date.UTC(2030, 5, 1 + hallDay++, 16));
  return (await one(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name, person_phone,
       guests, total, notes, session_name_ar)
     values ($1, $2, $3, ($4::timestamptz at time zone 'Asia/Riyadh')::date, $4, $4::timestamptz + interval '4 hours', $5, 'Hall Customer', $6,
             10, 100, $7, 'سهرة') returning id`, [v.biz, v.session, by, at, status, phone, notes])).id;
}
const hallStatus = async id => (await one('select status::text s from venue_bookings where id = $1', [id])).s;

// ---------------------------------------------------------------- who may close, and from which status
test('only the owner closes, signed in, and a closed business cannot be closed again', async () => {
  const s = await shop();
  await expectVisitorRefused(call(null, 'select close_business($1)', [s.biz]));
  await expectVisitorRefused(call(null, 'select * from closing_summary($1)', [s.biz]));
  for (const who of [F.OWNER, CUST1, F.ADMIN]) {
    await expectCode(close(who, s.biz), 'forbidden');
    await expectCode(call(who, 'select * from closing_summary($1)', [s.biz]), 'forbidden');
  }
  // a linked staff member is not the owner
  const staffUser = await user('Staff');
  await db.query('update staff set profile_id = $1 where id = $2', [staffUser, s.staff]);
  await expectCode(close(staffUser, s.biz), 'forbidden');
  await expectCode(close(s.owner, uid(5)), 'forbidden');
  assert.equal((await close(s.owner, s.biz)).rows[0].n, 0);
  const b = await one('select status::text s, status_note, status_changed_at from businesses where id = $1', [s.biz]);
  assert.equal(b.s, 'closed');
  assert.equal(b.status_note, '');
  assert.ok(b.status_changed_at);
  await expectCode(close(s.owner, s.biz), 'invalid_transition');
});

test('every status may close, a suspended or rejected business included', async () => {
  for (const status of ['pending', 'rejected', 'suspended', 'approved']) {
    const s = await shop({ status });
    await db.query(`update businesses set status_note = 'السبب' where id = $1`, [s.biz]);
    await close(s.owner, s.biz);
    const b = await one('select status::text s, status_note from businesses where id = $1', [s.biz]);
    assert.deepEqual(b, { s: 'closed', status_note: '' }, status);
  }
});

// ---------------------------------------------------------------- what is cancelled
test('it cancels upcoming bookings, hall bookings and walk-ins; past, started and other businesses stay', async () => {
  const s = await shop();
  const other = await shop();
  const v = await venue();
  const confirmed = await book(s);
  const pending = await book(s, { status: 'pending_payment', by: CUST2, name: 'Customer Two', phone: '+966500001002' });
  const walkIn = await book(s, { source: 'walk_in', by: null, forSelf: false, name: 'محمد', phone: null });
  const completed = await book(s, { at: past(), status: 'completed' });
  const noShow = await book(s, { at: past(), status: 'no_show' });
  const alreadyCancelled = await book(s, { status: 'cancelled_by_customer' });
  // in progress: it started ten minutes ago
  const inProgress = await book(s, { at: new Date(Date.now() - 10 * 60000), minutes: 60 });
  const otherBooking = await book(other);
  const hallUp = await hall(v);
  const hallPending = await hall(v, { status: 'pending_payment', by: CUST2, phone: '+966500001002' });
  const hallPast = await hall(v, { status: 'completed', start: new Date(Date.now() - 3 * 86400000) });
  const hallOther = await hall(v);
  await db.query('delete from notifications');

  assert.deepEqual(await summary(s.owner, s.biz), { upcoming: 3, packages: 0 }); // confirmed, pending, walk-in
  assert.equal((await close(s.owner, s.biz)).rows[0].n, 3);
  assert.equal(await statusOf(confirmed), 'cancelled_by_business');
  assert.equal(await statusOf(pending), 'cancelled_by_business');
  assert.equal(await statusOf(walkIn), 'cancelled_by_business');
  assert.ok((await one('select cancelled_at from bookings where id = $1', [confirmed])).cancelled_at);
  assert.equal(await statusOf(completed), 'completed');
  assert.equal(await statusOf(noShow), 'no_show');
  assert.equal(await statusOf(alreadyCancelled), 'cancelled_by_customer');
  assert.equal(await statusOf(inProgress), 'confirmed');
  assert.equal(await statusOf(otherBooking), 'confirmed');
  assert.equal(await hallStatus(hallUp), 'confirmed'); // another business: untouched
  assert.equal(await hallStatus(hallOther), 'confirmed');
});

test('hall bookings are cancelled like the others: upcoming ones, not past ones', async () => {
  const v = await venue();
  const up = await hall(v);
  const pending = await hall(v, { status: 'pending_payment', by: CUST2, phone: '+966500001002' });
  const done = await hall(v, { status: 'completed', start: new Date(Date.now() - 3 * 86400000) });
  const started = await hall(v, { start: new Date(Date.now() - 3600000) });
  await db.query('delete from notifications');
  assert.deepEqual(await summary(v.owner, v.biz), { upcoming: 2, packages: 0 });
  assert.equal((await close(v.owner, v.biz)).rows[0].n, 2);
  assert.equal(await hallStatus(up), 'cancelled_by_business');
  assert.equal(await hallStatus(pending), 'cancelled_by_business');
  assert.equal(await hallStatus(done), 'completed');
  assert.equal(await hallStatus(started), 'confirmed');
  assert.ok((await one('select cancelled_at from venue_bookings where id = $1', [up])).cancelled_at);
  // told once each, by push and by SMS
  for (const [id, by] of [[up, CUST1], [pending, CUST2]]) {
    const n = await rows(`select channel, user_id from notifications where venue_booking_id = $1 and kind = 'cancelled_by_business' order by channel`, [id]);
    assert.deepEqual(n.map(r => r.channel), ['push', 'sms']);
    assert.equal(n[0].user_id, by);
  }
});

test('a group is cancelled whole, counted once, and its booker is told once', async () => {
  const s = await shop();
  const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`, [s.biz, CUST3])).id;
  const people = [];
  for (const n of ['A', 'B', 'C']) people.push(await book(s, { by: CUST3, forSelf: false, name: n, phone: '+966500001003', group: g, at: future() }));
  const single = await book(s, { by: CUST2, name: 'Customer Two', phone: '+966500001002' });
  await db.query('delete from notifications');
  assert.deepEqual(await summary(s.owner, s.biz), { upcoming: 2, packages: 0 });
  assert.equal((await close(s.owner, s.biz)).rows[0].n, 2);
  for (const p of people) assert.equal(await statusOf(p), 'cancelled_by_business');
  const groupPush = await rows(`select 1 from notifications where booking_id = any($1) and kind = 'cancelled_by_business' and channel = 'push' and user_id = $2`, [people, CUST3]);
  assert.equal(groupPush.length, 1);
  const groupSms = await rows(`select phone from notifications where booking_id = any($1) and kind = 'cancelled_by_business' and channel = 'sms'`, [people]);
  assert.deepEqual(groupSms, [{ phone: '+966500001003' }]);
  assert.equal((await told(single, 'push')).length, 1);
});

test('each customer is told once by push and once by SMS, with the text built for a closed business', async () => {
  const s = await shop();
  const a = await book(s);
  const b = await book(s, { by: CUST2, name: 'Customer Two', phone: '+966500001002' });
  await db.query('delete from notifications');
  await close(s.owner, s.biz);
  for (const [id, who, phone] of [[a, CUST1, '+966500001001'], [b, CUST2, '+966500001002']]) {
    const push = await told(id, 'push');
    const sms = await told(id, 'sms');
    assert.equal(push.length, 1);
    assert.equal(push[0].user_id, who);
    assert.equal(sms.length, 1);
    assert.equal(sms[0].phone, phone);
    const t = await one(
      `select * from _notif_text((select id from notifications where booking_id = $1 and kind = 'cancelled_by_business' and channel = 'push'), now())`, [id]);
    assert.equal(t.title, 'أُلغي حجزك');
    assert.ok(t.body.includes('صالون الإغلاق'), t.body);
    assert.ok(t.body.includes('نعتذر عن ذلك'));
  }
  // nobody else is told, and no walk-in or owner notice about a cancellation by the customer
  assert.equal((await rows(`select 1 from notifications where kind = 'cancelled_by_customer'`)).length, 0);
});

test('reminders queued before the closing are not sent after it', async () => {
  const s = await shop();
  const id = await book(s, { by: CUST2, name: 'Customer Two', phone: '+966500001002' });
  const reminders = () => rows(`select channel, status, last_error from notifications where booking_id = $1 and kind::text like 'reminder%' order by kind, channel`, [id]);
  assert.deepEqual((await reminders()).map(r => r.status), ['queued', 'queued', 'queued', 'queued']);
  await close(s.owner, s.biz);
  await db.query(`update notifications set send_after = now() - interval '1 minute' where booking_id = $1`, [id]);
  await db.query('select dispatch_notifications()');
  assert.deepEqual((await reminders()).map(r => `${r.status}:${r.last_error}`), Array(4).fill('skipped:not_current'));
});

test('an owner with a walk-in only, or nothing upcoming, closes with no notice', async () => {
  const s = await shop();
  await book(s, { source: 'walk_in', by: null, forSelf: false, name: 'x', phone: null });
  await db.query('delete from notifications');
  assert.equal((await close(s.owner, s.biz)).rows[0].n, 1);
  assert.equal((await rows(`select 1 from notifications where kind = 'cancelled_by_business'`)).length, 0);
});

// ---------------------------------------------------------------- after the closing
test('a closed business is not found, takes no booking, walk-in, group or hall booking, and cannot be edited or reopened', async () => {
  const s = await shop();
  const s2 = await shop(); // stays open: the control
  const v = await venue();
  const staffMember = await user('Staff Member');
  await db.query('update staff set profile_id = $1 where id = $2', [staffMember, s.staff]);
  const ids = async who => (await call(who, 'select business_id from search_businesses(p_person_gender => $1::gender)', ['male'])).rows.map(r => r.business_id);
  assert.ok((await ids(null)).includes(s.biz));
  await close(s.owner, s.biz);
  await close(v.owner, v.biz);
  const visitorIds = await ids(null);
  assert.ok(!visitorIds.includes(s.biz));
  assert.ok(visitorIds.includes(s2.biz));
  assert.equal((await call(null, 'select 1 from businesses where id = $1', [s.biz])).rows.length, 0);
  assert.equal((await call(null, 'select 1 from businesses where id = $1', [v.biz])).rows.length, 0);
  assert.equal((await call(CUST1, 'select 1 from businesses where id = $1', [s.biz])).rows.length, 0);
  assert.equal((await call(s.owner, 'select 1 from businesses where id = $1', [s.biz])).rows.length, 1); // the owner still sees it
  assert.equal((await call(F.ADMIN, 'select 1 from businesses where id = $1', [s.biz])).rows.length, 1);

  const at = '2030-03-03T10:00:00+03:00'; // a Sunday
  await expectCode(call(CUST1, 'select create_booking($1, $2, $3)', [s.service, at, s.staff]), 'unavailable');
  await expectCode(call(CUST1, 'select create_booking($1, $2)', [s.service, at]), 'unavailable');
  await expectCode(call(s.owner, 'select create_walk_in($1, $2, $3)', [s.service, s.staff, at]), 'unavailable');
  await expectCode(call(staffMember, 'select create_walk_in($1, $2, $3)', [s.service, s.staff, at]), 'unavailable');
  await expectCode(call(CUST1, `select create_venue_booking(p_business_id => $1, p_date => $2::date, p_session_id => $3,
    p_section_ids => $4::uuid[], p_guests => 50)`, [v.biz, '2031-03-03', v.session, [v.section]]), 'unavailable');
  assert.equal((await rows('select 1 from bookings where business_id = $1', [s.biz])).length, 0);

  // the owner's direct writes and the admin's change are refused
  await expectCode(call(s.owner, `update businesses set status = 'approved' where id = $1`, [s.biz]), 'forbidden');
  await expectCode(call(s2.owner, `update businesses set status = 'closed' where id = $1`, [s2.biz]), 'forbidden'); // direct closing
  await expectCode(call(s.owner, `update businesses set description = 'new' where id = $1`, [s.biz]), 'forbidden');
  await expectCode(call(s.owner, `update businesses set phone = '+966555000999' where id = $1`, [s.biz]), 'forbidden');
  await expectCode(call(s.owner, `update businesses set status_note = '' where id = $1`, [s.biz]), 'forbidden');
  for (const st of ['approved', 'suspended', 'rejected', 'closed', 'pending']) {
    await expectCode(call(F.ADMIN, `select admin_set_business_status($1, $2::business_status, 'x')`, [s.biz, st]), 'invalid_transition');
  }
  assert.equal((await one('select status::text s from businesses where id = $1', [s.biz])).s, 'closed');
  // the open control is untouched, and the admin cannot close it either: closing is the owner's act
  await expectCode(call(F.ADMIN, `select admin_set_business_status($1, 'closed', 'x')`, [s2.biz]), 'invalid');
  await call(F.ADMIN, `select admin_set_business_status($1, 'suspended', 'x')`, [s2.biz]);
  await call(F.ADMIN, `select admin_set_business_status($1, 'approved')`, [s2.biz]);
  assert.equal((await one('select status::text s from businesses where id = $1', [s2.biz])).s, 'approved');
  await expectCode(call(s.owner, 'select resubmit_business($1)', [s.biz]), 'invalid');
});

test('a closed business sells no package and takes on no service or team member; its old ones stay as they are', async () => {
  const s = await shop();
  const open = await shop(); // the control
  const member = await user('Team Member', '+966500001050');
  await db.query('update staff set profile_id = $1 where id = $2', [member, s.staff]);
  const sell = x => call(x.owner, `select save_package($1, '0500001055', 'Package Customer', $2, 4) as id`, [x.biz, x.service]);
  const addStaff = x => call(x.owner, `insert into staff (business_id, section_id, name, gender, phone) values ($1, $2, 'New', 'male', '0500001051')`, [x.biz, x.section]);
  const addService = x => call(x.owner, `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'جديدة', 30, 10)`, [x.biz, x.section]);
  const before = (await sell(s)).rows[0].id;
  await close(s.owner, s.biz);
  for (const add of [sell, addStaff, addService]) {
    await expectCode(add(s), 'forbidden');
    await add(open);
  }
  // what was there can still be put right: a package ended, a team member taken off, and one who leaves
  await call(s.owner, 'select close_package($1)', [before]);
  await call(s.owner, 'update staff set active = false where id = $1', [s.staff]);
  await call(member, 'select leave_staff($1)', [s.staff]);
  assert.deepEqual(await one('select active, profile_id from staff where id = $1', [s.staff]), { active: false, profile_id: null });
});

test('an admin who owns a business closes it like any owner: not directly, and for good', async () => {
  const boss = await user('Admin Owner');
  await db.query('update profiles set is_admin = true where id = $1', [boss]);
  const s = await shop({ owner: boss });
  const id = await book(s);
  await expectCode(call(boss, `update businesses set status = 'closed' where id = $1`, [s.biz]), 'forbidden');
  assert.equal((await close(boss, s.biz)).rows[0].n, 1);
  assert.equal(await statusOf(id), 'cancelled_by_business');
  for (const st of ['approved', 'pending', 'suspended']) {
    await expectCode(call(boss, `update businesses set status = $2::business_status where id = $1`, [s.biz, st]), 'forbidden');
  }
  // the leave to close ends with the call, also inside a longer transaction
  const other = await shop({ owner: boss });
  const third = await shop({ owner: boss });
  await db.exec('begin');
  await close(boss, other.biz);
  assert.equal((await one(`select current_setting('app.close', true) v`)).v, '');
  await db.exec('commit');
  await expectCode(call(boss, `update businesses set status = 'closed' where id = $1`, [third.biz]), 'forbidden');
  // the account goes like any owner's
  await close(boss, third.biz);
  await call(boss, 'select delete_my_account()');
  assert.equal((await one('select owner_id from businesses where id = $1', [s.biz])).owner_id, null);
});

test('the admin list shows closed businesses and a closed filter', async () => {
  const s = await shop();
  await close(s.owner, s.biz);
  const all = (await call(F.ADMIN, 'select business_id, status from admin_businesses(null)')).rows;
  assert.equal(all.find(r => r.business_id === s.biz).status, 'closed');
  const closed = (await call(F.ADMIN, `select business_id from admin_businesses('closed')`)).rows;
  assert.ok(closed.some(r => r.business_id === s.biz));
  assert.ok(closed.every(r => r.business_id !== F.BARBER));
});

// ---------------------------------------------------------------- closing_summary
test('closing_summary counts upcoming bookings (a group once) and open packages only', async () => {
  const s = await shop();
  const v2 = await venue();
  await book(s);
  await book(s, { status: 'pending_payment' });
  await book(s, { at: past(), status: 'completed' });
  await book(s, { status: 'cancelled_by_customer' });
  const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`, [s.biz, CUST3])).id;
  for (const n of ['A', 'B']) await book(s, { by: CUST3, forSelf: false, name: n, group: g });
  const pkg = async (o = {}) => db.query(
    `insert into packages (business_id, phone, person_name, service_id, sessions_total, sessions_used, expires_on, closed_at)
     values ($1, '+966500001001', 'x', $2, $3, $4, $5, $6)`,
    [s.biz, s.service, o.total ?? 5, o.used ?? 1, o.expires ?? null, o.closed ?? null]);
  await pkg(); // open
  await pkg({ expires: '2099-01-01' }); // open, not yet expired
  await pkg({ used: 5 }); // used up
  await pkg({ expires: '2020-01-01' }); // expired
  await pkg({ closed: new Date() }); // closed
  assert.deepEqual(await summary(s.owner, s.biz), { upcoming: 3, packages: 2 });
  assert.deepEqual(await summary(v2.owner, v2.biz), { upcoming: 0, packages: 0 });
  await hall(v2);
  assert.deepEqual(await summary(v2.owner, v2.biz), { upcoming: 1, packages: 0 });
  // packages stay as they are when it closes: the customer keeps seeing what they paid for
  await close(s.owner, s.biz);
  assert.equal((await one('select count(*)::int n from packages where business_id = $1', [s.biz])).n, 5);
  const mine = (await call(CUST1, 'select business_name_ar from my_packages()')).rows;
  assert.equal(mine.length, 2);
  assert.equal(mine[0].business_name_ar, 'صالون الإغلاق');
});

// ---------------------------------------------------------------- deleting the account
test('the owner cannot delete the account while a business is open, and can once every one is closed', async () => {
  const o = await user('Two Shops');
  const open = await shop({ owner: o });
  const closing = await shop({ owner: o });
  await book(open);
  await book(closing);
  await expectCode(call(o, 'select delete_my_account()'), 'owns_business');
  await close(o, closing.biz);
  // two businesses, one closed and one open: still refused
  await expectCode(call(o, 'select delete_my_account()'), 'owns_business');
  assert.ok(await one('select 1 x from auth.users where id = $1', [o]));
  await close(o, open.biz);
  await call(o, 'select delete_my_account()');
  assert.equal(await one('select 1 x from auth.users where id = $1', [o]), undefined);
});

test('a suspended business and an unbooked approved one still block deletion until closed', async () => {
  for (const status of ['suspended', 'approved']) {
    const s = await shop({ status });
    await expectCode(call(s.owner, 'select delete_my_account()'), 'owns_business');
    await close(s.owner, s.biz);
    await call(s.owner, 'select delete_my_account()');
    // closed, never booked: it goes with the account
    assert.equal(await one('select 1 x from businesses where id = $1', [s.biz]), undefined);
  }
});

test('what stays and what is cleared when the owner of a closed, booked business deletes the account', async () => {
  const o = await user('Leaving Owner', '+966500001099');
  const s = await shop({ owner: o });
  await db.query(`update businesses set home_visits = true where id = $1`, [s.biz]);
  await db.query(`update services set home_visit = true where id = $1`, [s.service]);
  const staffUser = await user('Linked Staff');
  await db.query(`update staff set profile_id = $1, show_photo = true, photo_path = $3 where id = $2`, [staffUser, s.staff, `staff/${s.staff}/p1.jpg`]);
  const staff2 = (await one(
    `insert into staff (business_id, section_id, name, gender, phone) values ($1, $2, 'Second', 'male', '0500000888') returning id`,
    [s.biz, s.section])).id;
  await db.query('update staff set photo_path = $2 where id = $1', [staff2, `staff/${staff2}/p2.jpg`]);
  await db.query(`insert into business_photos (business_id, path) values ($1, 'biz/a.jpg'), ($1, 'biz/b.jpg')`, [s.biz]);
  await db.query(`insert into client_notes (business_id, phone, note) values ($1, '+966500001001', 'يفضّل المقص')`, [s.biz]);
  await db.query(`insert into client_notes (business_id, phone, note) values ($1, '+966500001001', 'other shop')`, [(await shop()).biz]);
  const past1 = await book(s, { at: past(), status: 'completed', notes: 'حساسية', home: true });
  const inProgress = await book(s, { at: new Date(Date.now() - 10 * 60000), minutes: 60, by: CUST2, name: 'Customer Two', phone: '+966500001002', notes: 'ملاحظة' });
  const upcoming = await book(s);
  await db.query(`insert into packages (business_id, phone, person_name, service_id, sessions_total, note) values ($1, '+966500001001', 'Customer One', $2, 4, 'دفع نقدًا')`, [s.biz, s.service]);
  await db.query(`insert into time_off (business_id, staff_id, starts_at, ends_at, reason) values ($1, $2, now(), now() + interval '1 day', 'إجازة مرضية')`, [s.biz, s.staff]);
  await db.query(`update businesses set address = 'شارع ٥', description = 'اتصل بنا 0555000111', description_en = 'Call 0555000111' where id = $1`, [s.biz]);
  const v = await venue();
  const hallBizOwner = v.owner;
  const hallPast = await hall(v, { status: 'completed', start: new Date(Date.now() - 3 * 86400000), notes: 'حفلة' });
  await db.query('delete from storage_cleanup');

  await close(o, s.biz);
  assert.equal(await statusOf(upcoming), 'cancelled_by_business');
  await call(o, 'select delete_my_account()');

  // the account is gone
  assert.equal(await one('select 1 x from auth.users where id = $1', [o]), undefined);
  assert.equal(await one('select 1 x from profiles where id = $1', [o]), undefined);
  // the business stays, closed, by name, with no owner, phone, address, location or text of the owner's
  const b = await one('select owner_id, status::text s, name_ar, name_en, phone, lat, lng, address, description, description_en from businesses where id = $1', [s.biz]);
  assert.deepEqual(b, { owner_id: null, s: 'closed', name_ar: 'صالون الإغلاق', name_en: 'Closing Salon', phone: null, lat: null, lng: null,
    address: '', description: '', description_en: '' });
  // the team's time off, with its reasons, is gone
  assert.equal((await rows('select 1 from time_off where business_id = $1', [s.biz])).length, 0);
  // photos and staff data are cleared; the files are queued for removal
  assert.equal((await rows('select 1 from business_photos where business_id = $1', [s.biz])).length, 0);
  const queued = (await rows('select path from storage_cleanup order by path')).map(r => r.path);
  assert.deepEqual(queued, ['biz/a.jpg', 'biz/b.jpg', `staff/${s.staff}/p1.jpg`, `staff/${staff2}/p2.jpg`].sort());
  for (const id of [s.staff, staff2]) {
    assert.deepEqual(await one('select profile_id, phone, photo_path, show_photo from staff where id = $1', [id]),
      { profile_id: null, phone: null, photo_path: null, show_photo: false });
  }
  assert.equal((await one('select name from staff where id = $1', [staff2])).name, 'Second');
  // the business's private notes about its clients are gone; another business's stay
  assert.equal((await rows('select 1 from client_notes where business_id = $1', [s.biz])).length, 0);
  assert.equal((await rows(`select 1 from client_notes where note = 'other shop'`)).length, 1);
  // bookings lose phone, notes and home address and location, and keep the person's name
  for (const id of [past1, inProgress, upcoming]) {
    const k = await one('select person_name, person_phone, notes, home_lat, home_lng, home_address from bookings where id = $1', [id]);
    assert.equal(k.person_phone, null);
    assert.equal(k.notes, '');
    assert.equal(k.home_lat, null);
    assert.equal(k.home_lng, null);
    assert.equal(k.home_address, null);
    assert.ok(k.person_name.startsWith('Customer'));
  }
  assert.equal(await statusOf(past1), 'completed');
  assert.equal(await statusOf(inProgress), 'confirmed');
  // packages (the customers' record, found by their number) stay, without the owner's note
  assert.deepEqual(await rows('select phone, person_name, note from packages where business_id = $1', [s.biz]),
    [{ phone: '+966500001001', person_name: 'Customer One', note: '' }]);
  // another business is untouched
  assert.equal((await one('select phone from businesses where id = $1', [v.biz])).phone, '+966555000222');
  assert.equal((await one('select notes from venue_bookings where id = $1', [hallPast])).notes, 'حفلة');
  assert.ok(hallBizOwner);

  // the customers still see the visit, with the business's name
  const mine = (await call(CUST1, 'select id, business_name_ar, business_phone, status, person_name from my_bookings(false)')).rows;
  const visit = mine.find(r => r.id === past1);
  assert.ok(visit, 'the past visit is listed');
  assert.equal(visit.business_name_ar, 'صالون الإغلاق');
  assert.equal(visit.business_phone, null);
  assert.equal((await call(CUST2, 'select id from my_bookings(true)')).rows.concat((await call(CUST2, 'select id from my_bookings(false)')).rows).some(r => r.id === inProgress), true);
  // an ownerless business breaks nothing: the admin list, the daily jobs and the owner-only reads
  const adminRow = (await call(F.ADMIN, 'select * from admin_businesses(null)')).rows.find(r => r.business_id === s.biz);
  assert.equal(adminRow.owner_name, '');
  assert.equal(adminRow.owner_phone, null);
  assert.equal(adminRow.status, 'closed');
  await db.query('select enqueue_daily_agenda(current_date)');
  await db.query('select dispatch_notifications()');
  assert.equal((await call(F.ADMIN, `select business_id from admin_businesses('closed')`)).rows.some(r => r.business_id === s.biz), true);
  assert.equal((await call(staffUser, 'select * from my_businesses()')).rows.length, 0);
  assert.equal(await call(CUST1, 'select is_business_owner($1) as x', [s.biz]).then(r => r.rows[0].x), false);
  // nobody can write to it: it has no owner, and a customer is refused as ever
  await expectCode(call(CUST1, 'select * from closing_summary($1)', [s.biz]), 'forbidden');
  await expectCode(call(CUST1, 'select set_booking_status($1, $2)', [past1, 'cancelled_by_business']), 'forbidden');
  // the customer's own cancellation of an in-progress booking still hits the same rule and notifies no one
  await expectCode(call(CUST2, 'select set_booking_status($1, $2)', [inProgress, 'cancelled_by_customer']), 'too_late');
});

test('a closed business with no booking, hall booking or package goes with the account; one with only a package stays', async () => {
  const s = await shop();
  await book(s, { status: 'cancelled_by_customer' }); // a booking row, even a cancelled one, keeps the business
  const empty = await shop({ owner: s.owner });
  const sold = await shop({ owner: s.owner }); // a package sold at the counter, never a booking: the customer's record stays
  await db.query(`insert into packages (business_id, phone, person_name, service_id, sessions_total) values ($1, '+966500001001', 'x', $2, 4)`, [sold.biz, sold.service]);
  await close(s.owner, s.biz);
  await close(s.owner, empty.biz);
  await close(s.owner, sold.biz);
  await call(s.owner, 'select delete_my_account()');
  assert.equal(await one('select 1 x from businesses where id = $1', [empty.biz]), undefined);
  assert.equal((await one('select owner_id from businesses where id = $1', [sold.biz])).owner_id, null);
  assert.equal((await rows('select 1 from packages where business_id = $1', [sold.biz])).length, 1);
  assert.equal((await one('select owner_id from businesses where id = $1', [s.biz])).owner_id, null);
});

test('a closed venue keeps its hall bookings by name only: phone and notes go', async () => {
  const v = await venue();
  const up = await hall(v, { notes: 'قادمة' });
  const done = await hall(v, { status: 'completed', start: new Date(Date.now() - 3 * 86400000), notes: 'حفلة' });
  await close(v.owner, v.biz);
  await call(v.owner, 'select delete_my_account()');
  assert.equal((await one('select owner_id from businesses where id = $1', [v.biz])).owner_id, null);
  for (const id of [up, done]) {
    assert.deepEqual(await one('select person_phone, notes, person_name from venue_bookings where id = $1', [id]),
      { person_phone: null, notes: '', person_name: 'Hall Customer' });
  }
  assert.equal(await hallStatus(up), 'cancelled_by_business');
  const mine = (await call(CUST1, 'select id, business_name_ar from my_venue_bookings(false)')).rows.concat(
    (await call(CUST1, 'select id, business_name_ar from my_venue_bookings(true)')).rows);
  assert.ok(mine.some(r => r.id === done && r.business_name_ar === 'قاعة الإغلاق'));
});

test('the owner who is also a customer: their own bookings elsewhere are handled as before', async () => {
  const o = await user('Owner and Customer', '+966500001098');
  const mine = await shop({ owner: o });
  const elsewhere = await shop();
  const visit = await book(elsewhere, { by: o, name: 'Owner and Customer', phone: '+966500001098' });
  await close(o, mine.biz);
  await call(o, 'select delete_my_account()');
  assert.equal(await statusOf(visit), 'cancelled_by_customer');
  assert.equal((await one('select booked_by from bookings where id = $1', [visit])).booked_by, null);
});

// ---------------------------------------------------------------- the copied functions
test('create_booking, create_walk_in and the owner-facing guards still behave on an open business', async () => {
  const s = await shop();
  const at = '2030-03-10T10:00:00+03:00';
  const id = (await call(CUST1, 'select create_booking($1, $2, $3) as id', [s.service, at, s.staff])).rows[0].id;
  assert.ok(id);
  await call(s.owner, 'select create_walk_in($1, $2, $3)', ['' + s.service, s.staff, '2030-03-10T12:00:00+03:00']);
  // an owner's ordinary edits and a resubmission stay allowed
  await call(s.owner, `update businesses set description = 'وصف' where id = $1`, [s.biz]);
  const rej = await shop({ status: 'rejected' });
  await call(rej.owner, 'select resubmit_business($1)', [rej.biz]);
  assert.equal((await one('select status::text s from businesses where id = $1', [rej.biz])).s, 'pending');
});

test('the new functions are signed-in only and the status stays closed for good', async () => {
  const sigs = (await rows(`select p.proname n, has_function_privilege('anon', p.oid, 'execute') a,
      has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('public', p.oid, 'execute') pub
    from pg_proc p where p.proname in ('close_business', 'closing_summary') and p.pronamespace = 'public'::regnamespace`));
  assert.equal(sigs.length, 2);
  for (const r of sigs) assert.deepEqual([r.a, r.u, r.pub], [false, true, false], r.n);
  assert.deepEqual((await rows(`select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'business_status' order by e.enumsortorder`)).map(r => r.enumlabel),
    ['pending', 'approved', 'rejected', 'suspended', 'closed']);
});
