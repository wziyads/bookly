import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const at = local => new Date(ry(local));
const ms = local => at(local).getTime();
const DAY = '2030-01-06';
const d = hm => `${DAY} ${hm}`;
const times = list => list.map(hm => ms(d(hm)));

// The salon (women only, event services) gets a second artist and a shorter service, so two people can be served
// together. Bridal stays with the first artist alone.
F.ARTIST2 = (await db.query(`insert into staff (business_id, section_id, name, gender, show_photo)
  values ($1, $2, 'Artist Two', 'female', false) returning id`, [F.SALON, F.SALON_SECTION])).rows[0].id;
await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '13:00', '23:00')`, [F.ARTIST2]);
F.MAKEUP = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price)
  values ($1, $2, 'Makeup', 60, 15, 300) returning id`, [F.SALON, F.SALON_SECTION])).rows[0].id;
F.HENNA = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price)
  values ($1, $2, 'Henna', 30, 100) returning id`, [F.SALON, F.SALON_SECTION])).rows[0].id;
for (const s of [F.ARTIST, F.ARTIST2]) {
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [s, F.MAKEUP]);
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [s, F.HENNA]);
}

// An event service for both men and women: a men's service that needs a man, and a women's service.
F.EVENTS = (await db.query(`insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status,
    slot_interval_min, min_notice_min, max_days_ahead)
  values ($1, 'event_service', 'Events', $2, '1010000001', 'both', 'approved', 30, 0, 36500) returning id`,
  [F.OWNER, F.BURAYDAH])).rows[0].id;
const evSection = async g => (await db.query('select id from sections where business_id = $1 and gender = $2',
  [F.EVENTS, g])).rows[0].id;
F.EV_M = await evSection('male');
F.EV_F = await evSection('female');
F.EM = (await db.query(`insert into staff (business_id, section_id, name, gender) values ($1, $2, 'EM', 'male') returning id`,
  [F.EVENTS, F.EV_M])).rows[0].id;
F.EF = (await db.query(`insert into staff (business_id, section_id, name, gender) values ($1, $2, 'EF', 'female') returning id`,
  [F.EVENTS, F.EV_F])).rows[0].id;
F.MEN = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price, same_gender_staff)
  values ($1, $2, 'Groom', 60, 200, true) returning id`, [F.EVENTS, F.EV_M])).rows[0].id;
F.WOMEN = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price)
  values ($1, $2, 'Bride', 60, 200) returning id`, [F.EVENTS, F.EV_F])).rows[0].id;
for (const [s, v] of [[F.EM, F.MEN], [F.EF, F.WOMEN]]) {
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [s, v]);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '23:00')`, [s]);
}

// Bookers with a phone number.
const uid = n => `00000000-0000-0000-0000-0000000000${n}`;
const CUST_G = uid('b1'), CUST_H = uid('b2'), CUST_DEL = uid('b3');
for (const [id, name, phone, gender] of [[CUST_G, 'Customer G', '+966500000077', 'female'],
                                         [CUST_H, 'Customer H', '+966500000088', 'male'],
                                         [CUST_DEL, 'Customer Del', '+966500000099', 'female']]) {
  await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, now())', [id, phone]);
  await db.query('update profiles set full_name = $2, gender = $3 where id = $1', [id, name, gender]);
}

const P = (service_id, gender, name) => ({ service_id, gender, name });
const SELF = service_id => ({ service_id, self: true });

const groupsOn = (biz = F.SALON) => db.query('update businesses set group_bookings = true where id = $1', [biz]);
const slots = async (people, arrangement = 'together', o = {}) => (await as(db, o.who ?? null,
  'select start_at from group_slots($1, $2::jsonb, $3::date, $4)',
  [o.biz ?? F.SALON, JSON.stringify(people), o.day ?? DAY, arrangement])).rows.map(r => r.start_at.getTime());
const group = async (who, start, people, arrangement = 'together', o = {}) => (await as(db, who,
  'select create_group_booking($1, $2, $3, $4::jsonb, $5) as id',
  [o.biz ?? F.SALON, ry(start), arrangement, JSON.stringify(people), o.notes ?? null])).rows[0].id;
const single = async (who, svc, start, staff = null, name = null, gender = null) => (await as(db, who,
  'select create_booking($1, $2, $3, $4, null, $5) as id', [svc, ry(start), staff, name, gender])).rows[0].id;
const setStatus = (who, id, status) => as(db, who, 'select set_booking_status($1, $2)', [id, status]);
const rowsOf = async gid => (await db.query(
  'select * from bookings where group_id = $1 order by starts_at, person_name', [gid])).rows;
const row = async id => (await db.query('select * from bookings where id = $1', [id])).rows[0];
const counts = async () => (await db.query(
  'select (select count(*)::int from bookings) b, (select count(*)::int from booking_groups) g')).rows[0];
const slotsOn = async (svc, gender = 'female') => (await db.query(
  'select slot_start, staff_ids from slots_on_date($1, $2, $3)', [svc, DAY, gender])).rows;
// Moves a booking so it started 30 minutes (plus h hours) ago.
const toPast = (id, h = 0) => db.query(`update bookings set starts_at = now() - make_interval(hours => $2) - interval '30 minutes',
  ends_at = now() - make_interval(hours => $2) + interval '30 minutes',
  busy_until = now() - make_interval(hours => $2) + interval '45 minutes' where id = $1`, [id, h]);

async function reset() {
  await db.query('delete from reviews');
  await db.query('delete from package_uses');
  await db.query('delete from packages');
  await db.query('delete from notifications');
  await db.query(`update profiles set locale = 'ar' where id = $1`, [CUST_G]);
  await db.query('delete from bookings');
  await db.query('delete from booking_groups');
  await db.query('delete from rooms where business_id = $1', [F.SALON]);
  await db.query('update services set needs_room = false, active = true where id = $1', [F.MAKEUP]);
  await db.query(`update businesses set group_bookings = false, status = 'approved', min_notice_min = 0,
                    max_days_ahead = 36500, cancel_free_hours = 2 where id in ($1, $2)`, [F.SALON, F.EVENTS]);
  await db.query('update staff set profile_id = null, active = true where id in ($1, $2)', [F.ARTIST, F.ARTIST2]);
}

// ---------------------------------------------------------------- settings and storage
test('settings: group bookings are off by default and only event services may offer them', async () => {
  try {
    const flags = (await db.query('select id, group_bookings from businesses where id in ($1, $2, $3)',
      [F.BARBER, F.SPA, F.SALON])).rows;
    assert.deepEqual(flags.map(r => r.group_bookings), [false, false, false]);
    await expectCode(as(db, F.OWNER, 'update businesses set group_bookings = true where id = $1', [F.BARBER]), 'invalid');
    await expectCode(db.query('update businesses set group_bookings = true where id = $1', [F.SPA]), 'invalid');
    await as(db, F.OWNER2, 'update businesses set group_bookings = true where id = $1', [F.SALON]);
    assert.equal((await db.query('select group_bookings from businesses where id = $1', [F.SALON])).rows[0].group_bookings, true);
  } finally { await reset(); }
});

test('booking_groups is closed to clients; bookings.group_id is cleared if a group row goes', async () => {
  try {
    for (const who of [null, F.CUST_M, F.OWNER2, F.ADMIN]) {
      await assert.rejects(as(db, who, 'select * from booking_groups'), /permission denied/);
      await assert.rejects(as(db, who, `insert into booking_groups (business_id, arrangement) values ($1, 'together')`,
        [F.SALON]), /permission denied/);
    }
    const rls = (await db.query(`select relrowsecurity from pg_class where relname = 'booking_groups'`)).rows[0];
    assert.equal(rls.relrowsecurity, true);
    const idx = (await db.query(`select indexdef from pg_indexes where tablename = 'bookings' and indexdef like '%(group_id)%'`)).rows;
    assert.equal(idx.length, 1);
    await assert.rejects(db.query(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'parallel')`,
      [F.SALON, CUST_G]), /check constraint/);

    await groupsOn();
    const gid = await group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')]);
    await db.query('delete from booking_groups where id = $1', [gid]);
    assert.equal((await db.query('select count(*)::int n from bookings where group_id is null')).rows[0].n, 2);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- group_slots
test('group_slots, together: a different staff member for each person', async () => {
  try {
    await groupsOn();
    const makeup = await slotsOn(F.MAKEUP);
    const both = makeup.filter(s => s.staff_ids.length === 2).map(s => s.slot_start.getTime());
    const two = await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')]);
    assert.deepEqual(two, both);
    assert.ok(two.includes(ms(d('13:00'))));
    assert.ok(!two.includes(ms(d('14:30'))), 'the makeup would run into the asr prayer');
    // signed in or not
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')], 'together', { who: CUST_G }), two);

    // one artist does bridal: two brides cannot be served together; three people need three artists
    assert.deepEqual(await slots([P(F.BRIDAL, 'female'), P(F.BRIDAL, 'female')]), []);
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')]), []);

    // makeup and bridal: bridal must have the first artist, so the makeup needs the second one free
    const bridal = new Set((await slotsOn(F.BRIDAL)).map(s => s.slot_start.getTime()));
    const mixed = makeup.filter(s => s.staff_ids.includes(F.ARTIST2) && bridal.has(s.slot_start.getTime()))
      .map(s => s.slot_start.getTime());
    assert.ok(mixed.length > 0);
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), P(F.BRIDAL, 'female')]), mixed);

    // the first artist is taken at 13:00 (until 14:15): those starts drop out
    await single(F.CUST_F, F.MAKEUP, d('13:00'), F.ARTIST);
    const left = await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')]);
    for (const hm of ['13:00', '13:30', '14:00']) assert.ok(!left.includes(ms(d(hm))), hm);
    assert.ok(left.includes(ms(d('15:30'))));
  } finally { await reset(); }
});

test('group_slots, one after another: each next person starts when the previous one is done', async () => {
  try {
    await groupsOn();
    // 60 minutes plus a 15-minute buffer: the second person starts 75 minutes later, or after a prayer that would be in
    // the way (13:00: asr, so 15:30); 21:00 would end the second after the shift.
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')], 'sequence'),
      times(['13:00', '13:30', '14:00', '15:30', '16:00', '16:30', '18:00', '19:30', '20:00', '20:30']));
    // one artist may serve both brides, one after the other
    const brides = await slots([P(F.BRIDAL, 'female'), P(F.BRIDAL, 'female')], 'sequence');
    assert.ok(brides.includes(ms(d('13:00'))));
    assert.ok(!brides.includes(ms(d('20:00'))));
  } finally { await reset(); }
});

test('group_slots: gender is checked per person', async () => {
  try {
    await groupsOn();
    await groupsOn(F.EVENTS);
    // a man for the women-only salon
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'male')]), []);
    assert.deepEqual(await slots([P(F.MAKEUP, 'male'), P(F.MAKEUP, 'female')], 'sequence'), []);
    // a woman for the men's service (it needs a man's staff); a man for the women's service
    assert.ok((await slots([P(F.MEN, 'male'), P(F.WOMEN, 'female')], 'together', { biz: F.EVENTS })).length > 0);
    assert.deepEqual(await slots([P(F.MEN, 'female'), P(F.WOMEN, 'female')], 'together', { biz: F.EVENTS }), []);
    assert.deepEqual(await slots([P(F.MEN, 'male'), P(F.WOMEN, 'male')], 'together', { biz: F.EVENTS }), []);
    // no gender, no time
    assert.deepEqual(await slots([P(F.MAKEUP, 'female'), { service_id: F.MAKEUP }]), []);
  } finally { await reset(); }
});

test('group_slots: notice, days ahead, the grid, and inputs', async () => {
  try {
    await groupsOn();
    const two = [P(F.MAKEUP, 'female'), P(F.MAKEUP, 'female')];
    const all = await slots(two);
    assert.ok(all.length > 0);
    for (const t of all) {
      assert.equal(new Date(t).getUTCMinutes() % 30, 0);
      assert.ok(t >= ms(d('00:00')) && t < ms('2030-01-07 00:00'));
    }
    await db.query('update businesses set max_days_ahead = 1 where id = $1', [F.SALON]);
    assert.deepEqual(await slots(two), []);
    await db.query('update businesses set max_days_ahead = 36500, min_notice_min = 10000000 where id = $1', [F.SALON]);
    assert.deepEqual(await slots(two), []);
    await db.query('update businesses set min_notice_min = 0 where id = $1', [F.SALON]);
    await db.query(`update businesses set status = 'suspended' where id = $1`, [F.SALON]);
    assert.deepEqual(await slots(two), []);
    await db.query(`update businesses set status = 'approved' where id = $1`, [F.SALON]);

    await expectCode(slots(two, 'parallel'), 'invalid');
    await expectCode(slots(two, null), 'invalid');
    await expectCode(slots([P(F.MAKEUP, 'female')]), 'invalid');
    await expectCode(slots(Array(7).fill(P(F.MAKEUP, 'female'))), 'invalid');
    await expectCode(slots({ service_id: F.MAKEUP }), 'invalid');
    await expectCode(slots([P(F.MAKEUP, 'female'), { gender: 'female' }]), 'invalid');
    await expectCode(slots([P(F.MAKEUP, 'female'), P('not-a-uuid', 'female')]), 'invalid');
    await expectCode(slots([P(F.MAKEUP, 'female'), P(F.HAIRCUT, 'female')]), 'invalid');
    await expectCode(slots([P(F.MAKEUP, 'female'), P(F.MAKEUP, 'x')]), 'invalid');
    await expectCode(slots(two, 'together', { biz: F.BARBER }), 'group_unavailable');
    await db.query('update businesses set group_bookings = false where id = $1', [F.SALON]);
    await expectCode(slots(two), 'group_unavailable');
  } finally { await reset(); }
});

// ---------------------------------------------------------------- create_group_booking
test('together: everyone starts at the chosen time, each with a different artist; one ordinary row per person', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Sara')], 'together',
      { notes: 'عرس' });
    const g = (await db.query('select * from booking_groups where id = $1', [gid])).rows[0];
    assert.equal(g.business_id, F.SALON);
    assert.equal(g.booked_by, CUST_G);
    assert.equal(g.arrangement, 'together');

    const rows = await rowsOf(gid);
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].staff_id, rows[1].staff_id);
    const [me, sara] = rows[0].for_self ? rows : [rows[1], rows[0]];
    assert.deepEqual([me.person_name, me.person_gender, me.for_self], ['Customer G', 'female', true]);
    assert.deepEqual([sara.person_name, sara.person_gender, sara.for_self], ['Sara', 'female', false]);
    for (const r of rows) {
      assert.deepEqual(r.starts_at, at(d('13:00')));
      assert.deepEqual(r.busy_from, at(d('13:00')));
      assert.deepEqual(r.ends_at, at(d('14:00')));
      assert.deepEqual(r.busy_until, at(d('14:15')));
      assert.equal(r.person_phone, '+966500000077');
      assert.equal(r.booked_by, CUST_G);
      assert.equal(r.source, 'app');
      assert.equal(r.status, 'confirmed');
      assert.equal(r.price, '300.00');
      assert.equal(r.notes, 'عرس');
      assert.equal(r.business_id, F.SALON);
      assert.equal(r.at_home, false);
    }
    // the artists are taken for everyone else
    const left = await slotsOn(F.MAKEUP);
    assert.ok(!left.some(s => s.slot_start.getTime() === ms(d('13:00'))));
    await expectCode(single(F.CUST_F, F.MAKEUP, d('13:00')), 'staff_busy');
  } finally { await reset(); }
});

test('together looks further when the first choice would leave someone without an artist', async () => {
  try {
    await groupsOn();
    // the second artist has more bookings that day, so the first artist is tried first for the makeup
    await single(F.CUST_F, F.MAKEUP, d('21:30'), F.ARTIST2);
    const gid = await group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Huda'), P(F.BRIDAL, 'female', 'Sara')]);
    const rows = await rowsOf(gid);
    const by = Object.fromEntries(rows.map(r => [r.person_name, r.staff_id]));
    assert.equal(by.Sara, F.ARTIST);
    assert.equal(by.Huda, F.ARTIST2);
  } finally { await reset(); }
});

test('together never gives two people the same artist (Review Focus 2)', async () => {
  try {
    await groupsOn();
    await expectCode(group(CUST_G, d('13:00'), [P(F.BRIDAL, 'female', 'Sara'), P(F.BRIDAL, 'female', 'Huda')]),
      'staff_busy');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'A'), P(F.MAKEUP, 'female', 'B'),
      P(F.MAKEUP, 'female', 'C')]), 'staff_busy');
    assert.deepEqual(await counts(), { b: 0, g: 0 });
  } finally { await reset(); }
});

test('one after another: end plus buffer, any eligible staff (the same allowed), later starts off the grid', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')],
      'sequence');
    assert.equal((await db.query('select arrangement from booking_groups where id = $1', [gid])).rows[0].arrangement,
      'sequence');
    const [a, b] = await rowsOf(gid);
    assert.deepEqual([a.person_name, a.starts_at, a.ends_at, a.busy_until],
      ['Reem', at(d('19:30')), at(d('20:30')), at(d('20:45'))]);
    assert.deepEqual([b.person_name, b.starts_at, b.ends_at, b.busy_until],
      ['Lama', at(d('20:45')), at(d('21:45')), at(d('22:00'))]);
  } finally { await reset(); }
});

test('one after another: one artist may serve both people', async () => {
  try {
    await groupsOn();
    // the second bride's time runs through the evening prayers
    const brides = await group(CUST_H, d('13:00'), [P(F.BRIDAL, 'female', 'Bride One'), P(F.BRIDAL, 'female', 'Bride Two')],
      'sequence');
    const [b1, b2] = await rowsOf(brides);
    assert.equal(b1.staff_id, F.ARTIST);
    assert.equal(b2.staff_id, F.ARTIST);
    assert.deepEqual(b2.starts_at, b1.busy_until);
  } finally { await reset(); }
});

test('the chosen start must be on the grid', async () => {
  try {
    await groupsOn();
    await expectCode(group(CUST_G, d('19:45'), [P(F.MAKEUP, 'female', 'A'), P(F.MAKEUP, 'female', 'B')], 'sequence'),
      'off_grid');
    await expectCode(group(CUST_G, d('13:15'), [P(F.MAKEUP, 'female', 'A'), P(F.MAKEUP, 'female', 'B')]), 'off_grid');
    assert.deepEqual(await counts(), { b: 0, g: 0 });

    // together, the start is on the grid of each person's staff member, as for a single booking: an artist whose day
    // starts at 12:45 takes people at 12:45, 13:15, ... and never at 13:00
    await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time) values ($1, $2, '12:45', '23:00')`,
      [F.ARTIST2, DAY]);
    const two = [P(F.MAKEUP, 'female', 'A'), P(F.MAKEUP, 'female', 'B')];
    assert.deepEqual(await slots(two), []);
    await expectCode(group(CUST_G, d('13:00'), two), 'staff_busy');
    // one after another, only the first start counts
    assert.ok((await slots(two, 'sequence')).includes(ms(d('19:30'))));
  } finally {
    await db.query('delete from shift_overrides where staff_id = $1', [F.ARTIST2]);
    await reset();
  }
});

test('all or nothing: a person who cannot be placed stores nothing (Review Focus 1)', async () => {
  try {
    await groupsOn();
    const two = [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')];
    // gender: the second person is a man
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'male', 'Ali')]),
      'gender_section');
    // prayer: together, the second person's makeup would run into asr (nobody waits when everyone starts at once)
    await expectCode(group(CUST_G, d('14:30'), [P(F.BRIDAL, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')]), 'prayer');
    assert.deepEqual(await counts(), { b: 0, g: 0 });

    // taken meanwhile: the time was offered, then someone else took one of the artists
    assert.ok((await slots(two)).includes(ms(d('13:00'))));
    await single(F.CUST_F, F.MAKEUP, d('13:00'), F.ARTIST);
    await expectCode(group(CUST_G, d('13:00'), two), 'staff_busy');
    assert.deepEqual(await counts(), { b: 1, g: 0 });
  } finally { await reset(); }
});

test('rooms: together needs a room per person; one after another can share one', async () => {
  try {
    await groupsOn();
    await db.query('update services set needs_room = true where id = $1', [F.MAKEUP]);
    const room1 = (await db.query(`insert into rooms (business_id, section_id, name) values ($1, $2, 'Room A') returning id`,
      [F.SALON, F.SALON_SECTION])).rows[0].id;
    const two = [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')];
    assert.deepEqual(await slots(two), []);
    // each person alone would find the room free: the second one fails and the first one's row goes too
    await expectCode(group(CUST_G, d('13:00'), two), 'no_room');
    assert.deepEqual(await counts(), { b: 0, g: 0 });

    const seq = await group(CUST_G, d('19:30'), two, 'sequence');
    assert.deepEqual((await rowsOf(seq)).map(r => r.room_id), [room1, room1]);

    const room2 = (await db.query(`insert into rooms (business_id, section_id, name) values ($1, $2, 'Room B') returning id`,
      [F.SALON, F.SALON_SECTION])).rows[0].id;
    assert.ok((await slots(two)).includes(ms(d('13:00'))));
    const tog = await group(CUST_H, d('13:00'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')]);
    assert.deepEqual((await rowsOf(tog)).map(r => r.room_id).sort(), [room1, room2].sort());
  } finally { await reset(); }
});

test('gender per person when booking (Review Focus 3)', async () => {
  try {
    await groupsOn();
    await groupsOn(F.EVENTS);
    // a man may book for women; he may not be one of the people at a women-only salon
    const gid = await group(CUST_H, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')]);
    assert.equal((await rowsOf(gid)).length, 2);
    await expectCode(group(CUST_H, d('19:30'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Reem')], 'sequence'),
      'gender_section');
    // a woman for the men's service
    await expectCode(group(CUST_G, d('16:00'), [P(F.MEN, 'female', 'Noura'), P(F.WOMEN, 'female', 'Sara')], 'together',
      { biz: F.EVENTS }), 'gender_section');
    // a man and a woman together: each with staff of their own gender
    const mixed = await group(CUST_G, d('16:00'), [P(F.MEN, 'male', 'Fahad'), P(F.WOMEN, 'female', 'Sara')], 'together',
      { biz: F.EVENTS });
    const by = Object.fromEntries((await rowsOf(mixed)).map(r => [r.person_name, [r.staff_id, r.person_gender]]));
    assert.deepEqual(by, { Fahad: [F.EM, 'male'], Sara: [F.EF, 'female'] });
    // a guest needs a gender; so does a booker who is one of the people
    await expectCode(group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'A'), { service_id: F.MAKEUP, name: 'B' }],
      'sequence'), 'gender_required');
    await expectCode(group(F.CUST_NOGENDER, d('19:30'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'B')], 'sequence'),
      'gender_required');
    assert.deepEqual(await counts(), { b: 4, g: 2 });
  } finally { await reset(); }
});

test('inputs: sign-in, people, self, names, duplicates, notes, the business', async () => {
  try {
    await groupsOn();
    const two = [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')];
    await expectVisitorRefused(group(null, d('13:00'), two));
    await expectCode(group(CUST_G, d('13:00'), two, 'parallel'), 'invalid');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara')]), 'invalid');
    await expectCode(group(CUST_G, d('13:00'), Array.from({ length: 7 }, (_, i) => P(F.MAKEUP, 'female', `P${i}`))),
      'invalid');
    await expectCode(group(CUST_G, d('13:00'), { service_id: F.MAKEUP }), 'invalid');
    await expectCode(group(CUST_G, d('13:00'), [SELF(F.MAKEUP), SELF(F.MAKEUP)]), 'invalid');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), { ...P(F.MAKEUP, 'female', 'H'), self: 'yes' }]),
      'invalid');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'woman', 'Huda')]), 'invalid');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.HAIRCUT, 'female', 'Huda')]), 'invalid');

    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', '  ')]),
      'name_required');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female')]), 'name_required');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'x'.repeat(81))]),
      'too_long');
    await expectCode(group(CUST_G, d('13:00'), two, 'together', { notes: 'x'.repeat(501) }), 'too_long');
    await expectCode(group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', ' sara ')]),
      'duplicate');
    await expectCode(group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'customer g')]), 'duplicate');

    await expectCode(group(CUST_G, d('13:00'), two, 'together', { biz: F.BARBER }), 'group_unavailable');
    await db.query(`update services set active = false where id = $1`, [F.MAKEUP]);
    await expectCode(group(CUST_G, d('13:00'), two), 'unavailable');
    await db.query(`update services set active = true where id = $1`, [F.MAKEUP]);
    await db.query(`update businesses set status = 'suspended' where id = $1`, [F.SALON]);
    await expectCode(group(CUST_G, d('13:00'), two), 'unavailable');
    await db.query(`update businesses set status = 'approved', group_bookings = false where id = $1`, [F.SALON]);
    await expectCode(group(CUST_G, d('13:00'), two), 'group_unavailable');
    assert.deepEqual(await counts(), { b: 0, g: 0 });

    // an 80-character name is fine; the self person's name and gender come from the profile, not the item
    await groupsOn();
    const gid = await group(CUST_G, d('13:00'), [{ ...SELF(F.MAKEUP), name: 'Ignored', gender: 'male' },
      P(F.MAKEUP, 'female', 'x'.repeat(80))]);
    const me = (await rowsOf(gid)).find(r => r.for_self);
    assert.deepEqual([me.person_name, me.person_gender], ['Customer G', 'female']);
    assert.equal((await rowsOf(gid))[0].notes, '');
  } finally { await reset(); }
});

test('limits: a group counts once towards the three bookings (Review Focus 4)', async () => {
  try {
    await groupsOn();
    // a group of two and a single: three rows, two bookings
    await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    await single(CUST_G, F.MAKEUP, d('13:00'));
    // so another group fits, and then a single would be the fourth booking
    await group(CUST_G, d('15:30'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')]);
    await expectCode(single(CUST_G, F.MAKEUP, d('18:00')), 'booking_limit');
    await expectCode(group(CUST_G, d('18:00'), [P(F.MAKEUP, 'female', 'Hind'), P(F.MAKEUP, 'female', 'Rana')]),
      'booking_limit');
    assert.deepEqual(await counts(), { b: 5, g: 2 });
    // two singles and a group are the three; a single and a group were two
    await db.query('delete from bookings'); await db.query('delete from booking_groups');
    await single(CUST_G, F.MAKEUP, d('13:00'));
    await single(CUST_G, F.MAKEUP, d('15:30'));
    await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    await expectCode(single(CUST_G, F.MAKEUP, d('16:30')), 'booking_limit');
  } finally { await reset(); }
});

test('person lock: a person already booked blocks the group; two people may not share a name (Review Focus 4)', async () => {
  try {
    await groupsOn();
    // the booker herself, at another business at the same time
    await single(CUST_G, F.MASSAGE_F, d('13:00'));
    await expectCode(group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Sara')]), 'person_busy');
    // a guest already booked by this account
    await single(CUST_G, F.MASSAGE_F, d('16:00'), null, 'Noura', 'female');
    await expectCode(group(CUST_G, d('16:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', ' noura ')]),
      'person_busy');
    // one after another: each person is checked over their own time
    await single(CUST_G, F.MAKEUP, d('21:00'), F.ARTIST, 'Lama', 'female');
    await expectCode(group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence'),
      'person_busy');
    const ok = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Lama'), P(F.MAKEUP, 'female', 'Reem')], 'sequence');
    assert.equal((await rowsOf(ok)).length, 2);
    // and a person in a group blocks a single booking for them
    await expectCode(single(CUST_G, F.WOMEN, d('21:00'), null, 'reem', 'female'), 'person_busy');
    assert.deepEqual(await counts(), { b: 5, g: 1 });
  } finally { await reset(); }
});

test('locks: the business row first, then the account; a group before its bookings', async () => {
  const r = await db.query(`select pg_get_functiondef('create_group_booking(uuid,timestamptz,text,jsonb,text)'::regprocedure) as def`);
  const def = r.rows[0].def;
  assert.match(def, /for update/);
  assert.match(def, /pg_advisory_xact_lock/);
  assert.ok(def.indexOf('for update') < def.indexOf('pg_advisory_xact_lock'));
  // a status change takes the group before the booking, so two changes in one group queue instead of deadlocking
  const st = (await db.query(`select pg_get_functiondef('set_booking_status(uuid,booking_status)'::regprocedure) as def`)).rows[0].def;
  assert.ok(st.indexOf('from booking_groups where id = v_group for update') > 0);
  assert.ok(st.indexOf('from booking_groups where id = v_group for update') < st.indexOf('from bookings where id = p_booking_id for update'));
});

// ---------------------------------------------------------------- cancelling
test('the booker cancels every upcoming person; the free window counts from the first start (Review Focus 5)', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    const other = await group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')]);
    const mine = await single(CUST_G, F.MAKEUP, d('21:00'));
    // free until H hours before: Lama's own start (20:45) is outside that, the group's first start (19:30) is not
    const H = Math.floor((ms(d('19:30')) - Date.now()) / 3600000) + 1;
    await db.query('update businesses set cancel_free_hours = $2 where id = $1', [F.SALON, H]);

    await expectCode(setStatus(CUST_H, (await rowsOf(gid))[1].id, 'cancelled_by_customer'), 'forbidden');
    const lama = (await rowsOf(gid)).find(r => r.person_name === 'Lama');
    await setStatus(CUST_G, lama.id, 'cancelled_by_customer');
    for (const r of await rowsOf(gid)) {
      assert.equal(r.status, 'cancelled_by_customer', r.person_name);
      assert.ok(r.cancelled_at);
      assert.equal(r.late_cancel, true, r.person_name);
    }
    for (const r of await rowsOf(other)) assert.equal(r.status, 'confirmed');
    assert.equal((await row(mine)).status, 'confirmed');
    // a single booking at 21:00 is still free to cancel
    await setStatus(CUST_G, mine, 'cancelled_by_customer');
    assert.equal((await row(mine)).late_cancel, false);

    // the business sees every person cancelled
    const cal = (await as(db, F.OWNER2, 'select * from business_bookings($1, $2, $3, null, true)',
      [F.SALON, ry(d('00:00')), ry('2030-01-07 00:00')])).rows.filter(r => r.group_id === gid);
    assert.deepEqual(cal.map(r => r.status), ['cancelled_by_customer', 'cancelled_by_customer']);
    const open = (await as(db, F.OWNER2, 'select * from business_bookings($1, $2, $3)',
      [F.SALON, ry(d('00:00')), ry('2030-01-07 00:00')])).rows.filter(r => r.group_id === gid);
    assert.deepEqual(open, []);
  } finally { await reset(); }
});

test('cancelling leaves a person who has already started, and only upcoming people go', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    const [reem, lama] = await rowsOf(gid);
    await toPast(reem.id);
    await expectCode(setStatus(CUST_G, reem.id, 'cancelled_by_customer'), 'too_late');
    await setStatus(CUST_G, lama.id, 'cancelled_by_customer');
    assert.equal((await row(reem.id)).status, 'confirmed');
    const l = await row(lama.id);
    assert.equal(l.status, 'cancelled_by_customer');
    assert.equal(l.late_cancel, true, 'the group had already started');
  } finally { await reset(); }
});

test('the business marks each person separately and cancels the whole group', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    const [reem, lama] = await rowsOf(gid);
    await toPast(reem.id);
    await setStatus(F.OWNER2, reem.id, 'completed');
    assert.equal((await row(lama.id)).status, 'confirmed');
    await setStatus(F.OWNER2, lama.id, 'cancelled_by_business');
    assert.equal((await row(reem.id)).status, 'completed');
    assert.equal((await row(lama.id)).status, 'cancelled_by_business');

    // together: the owner's cancel reaches everyone; a staff member's only their own people (0061)
    const tog = await group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')]);
    const t1 = await group(CUST_H, d('16:00'), [P(F.MAKEUP, 'female', 'Huda'), P(F.MAKEUP, 'female', 'Sara')]);
    await setStatus(F.OWNER2, (await rowsOf(tog))[0].id, 'cancelled_by_business');
    assert.deepEqual((await rowsOf(tog)).map(r => r.status), ['cancelled_by_business', 'cancelled_by_business']);
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.ARTIST2]);
    const hers = (await rowsOf(t1)).find(r => r.staff_id === F.ARTIST2);
    await setStatus(F.STAFF_USER, hers.id, 'cancelled_by_business');
    assert.deepEqual((await rowsOf(t1)).map(r => [r.staff_id === F.ARTIST2, r.status]).sort(),
      [[false, 'confirmed'], [true, 'cancelled_by_business']]);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- reads
test('my_bookings and business_bookings carry the group at the end of each row', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')], 'sequence');
    const one = await single(CUST_G, F.MAKEUP, d('13:00'), F.ARTIST);

    const mine = await as(db, CUST_G, 'select * from my_bookings()');
    // 0036 adds busy_from after the group (33-polish); 0037 adds pet_id after it (34-pets); 0043 site_visit (40-site-visits);
    // 0063 district_en (59-business-en-text)
    assert.deepEqual(mine.fields.map(f => f.name), [
      'id', 'business_id', 'business_name_ar', 'business_name_en', 'business_phone', 'district', 'cancel_free_hours',
      'service_name_ar', 'service_name_en', 'staff_name', 'starts_at', 'ends_at', 'price', 'status', 'for_self',
      'person_name', 'late_cancel', 'notes', 'at_home', 'travel_fee', 'home_address', 'home_lat', 'home_lng',
      'group_id', 'group_size', 'group_arrangement', 'busy_from', 'pet_id', 'site_visit', 'district_en']);
    const g = mine.rows.filter(r => r.group_id === gid);
    assert.equal(g.length, 2);
    for (const r of g) assert.deepEqual([r.group_size, r.group_arrangement], [2, 'sequence']);
    const s = mine.rows.find(r => r.id === one);
    assert.deepEqual([s.group_id, s.group_size, s.group_arrangement], [null, null, null]);

    const cal = await as(db, F.OWNER2, 'select * from business_bookings($1, $2, $3)',
      [F.SALON, ry(d('00:00')), ry('2030-01-07 00:00')]);
    // 0037 adds the booked pet after the group (34-pets); 0043 site_visit after it (40-site-visits)
    assert.deepEqual(cal.fields.map(f => f.name), [
      'id', 'service_id', 'service_name_ar', 'service_name_en', 'staff_id', 'staff_name', 'room_id', 'starts_at',
      'ends_at', 'busy_until', 'status', 'source', 'person_first_name', 'person_name', 'person_phone', 'person_gender',
      'notes', 'price', 'late_cancel', 'conflict', 'busy_from', 'at_home', 'travel_fee', 'home_address', 'home_lat',
      'home_lng', 'group_id', 'group_size', 'pet_id', 'pet_species', 'pet_breed', 'pet_size', 'pet_sex', 'pet_birth_date',
      'site_visit']);
    const gc = cal.rows.filter(r => r.group_id === gid);
    assert.equal(gc.length, 2);
    for (const r of gc) {
      assert.equal(r.group_size, 2);
      assert.equal(r.person_phone, '+966500000077');
    }
    const sc = cal.rows.find(r => r.id === one);
    assert.deepEqual([sc.group_id, sc.group_size], [null, null]);

    // a staff member sees names and the phone only on the people assigned to them
    const lama = (await rowsOf(gid)).find(r => r.person_name === 'Lama');
    const otherStaff = [F.ARTIST, F.ARTIST2].find(s => s !== lama.staff_id);
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, otherStaff]);
    const theirs = (await as(db, F.STAFF_USER, 'select * from business_bookings($1, $2, $3)',
      [F.SALON, ry(d('00:00')), ry('2030-01-07 00:00')])).rows.find(r => r.id === lama.id);
    assert.equal(theirs.person_phone, null);
    assert.equal(theirs.person_name, null);
    assert.equal(theirs.group_size, 2);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- one booking: one message, one package use, one review
const G_PHONE = '+966500000077';
// The booker's notifications (push to the account, SMS to the phone) about a group's rows, as "kind/channel" counts.
const toBooker = async gid => Object.fromEntries((await db.query(
  `select n.kind::text || '/' || n.channel as k, count(*)::int as c
     from notifications n join bookings k on k.id = n.booking_id
    where k.group_id = $1 and (n.user_id = $2 or n.phone = $3) group by 1`, [gid, CUST_G, G_PHONE])).rows
  .map(r => [r.k, r.c]));
const toOwner = async (gid, kind) => (await db.query(
  `select count(*)::int as c from notifications n join bookings k on k.id = n.booking_id
    where k.group_id = $1 and n.user_id = $2 and n.kind = $3`, [gid, F.OWNER2, kind])).rows[0].c;
const noteOf = async (gid, kind, channel = 'push') => (await db.query(
  `select n.id from notifications n join bookings k on k.id = n.booking_id
    where k.group_id = $1 and n.kind = $2 and n.channel = $3`, [gid, kind, channel])).rows;
const text = async (id, now) => (await db.query('select * from _notif_text($1, $2)', [id, now])).rows[0];

test('notifications: a group of three is one confirmation and one set of reminders for the booker', async () => {
  try {
    await groupsOn();
    // three guests: no "booked for you" SMS, since the phone on every row is the booker's
    const gid = await group(CUST_G, d('19:30'), [P(F.HENNA, 'female', 'Sara'), P(F.HENNA, 'female', 'Huda'),
      P(F.HENNA, 'female', 'Mona')], 'sequence');
    assert.deepEqual(await toBooker(gid), {
      'booking_confirmed/push': 1, 'booking_confirmed/sms': 1,
      'reminder_24h/push': 1, 'reminder_24h/sms': 1, 'reminder_2h/push': 1, 'reminder_2h/sms': 1 });
    assert.equal((await noteOf(gid, 'guest_booked', 'sms')).length, 0);
    // the business still hears of each person
    assert.equal(await toOwner(gid, 'new_booking'), 3);

    // the text says it is a group, at the group's start
    const [conf] = await noteOf(gid, 'booking_confirmed');
    const t = await text(conf.id, ry('2030-01-05 12:00'));
    assert.match(t.body, /مجموعة، ٣/);
    assert.match(t.body, /٧:٣٠ م/);
    const [rem] = await noteOf(gid, 'reminder_2h', 'sms');
    const r = await text(rem.id, ry(d('17:30')));
    assert.match(r.body, /مجموعة، ٣/);
    await db.query(`update profiles set locale = 'en' where id = $1`, [CUST_G]);
    assert.match((await text(conf.id, ry('2030-01-05 12:00'))).body, /group of 3 at Salon/);

    // with the booker among the people, still one of each
    const mine = await group(CUST_H, d('13:00'), [P(F.MAKEUP, 'female', 'Sara'), P(F.MAKEUP, 'female', 'Huda')]);
    assert.equal((await noteOf(mine, 'booking_confirmed')).length, 1);
    assert.equal((await noteOf(mine, 'reminder_2h')).length, 1);
  } finally { await reset(); }
});

test('notifications: cancelling a group is one message for the booker', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('19:30'), [P(F.HENNA, 'female', 'Sara'), P(F.HENNA, 'female', 'Huda'),
      P(F.HENNA, 'female', 'Mona')], 'sequence');
    await db.query('delete from notifications');
    await setStatus(F.OWNER2, (await rowsOf(gid))[2].id, 'cancelled_by_business');
    assert.deepEqual(await toBooker(gid), { 'cancelled_by_business/push': 1, 'cancelled_by_business/sms': 1 });
    const [c] = await noteOf(gid, 'cancelled_by_business');
    const t = await text(c.id, ry('2030-01-05 12:00'));
    assert.match(t.body, /مجموعة، ٣/);
    assert.match(t.body, /٧:٣٠ م/);
    // whichever person's row carries the message, it gives the group's first start
    await db.query('update notifications set booking_id = $2 where id = $1', [c.id, (await rowsOf(gid))[2].id]);
    assert.match((await text(c.id, ry('2030-01-05 12:00'))).body, /٧:٣٠ م/);

    // the first person had started: the message is about the two still to come, at the second person's start
    const late = await group(CUST_G, d('13:00'), [P(F.HENNA, 'female', 'Reem'), P(F.HENNA, 'female', 'Lama'),
      P(F.HENNA, 'female', 'Dana')], 'sequence');
    const [first, second] = await rowsOf(late);
    await toPast(first.id);
    await setStatus(F.OWNER2, second.id, 'cancelled_by_business');
    assert.deepEqual(await toBooker(late), {
      'booking_confirmed/push': 1, 'booking_confirmed/sms': 1, 'reminder_24h/push': 1, 'reminder_24h/sms': 1,
      'reminder_2h/push': 1, 'reminder_2h/sms': 1, 'cancelled_by_business/push': 1, 'cancelled_by_business/sms': 1 });
    const [lc] = await noteOf(late, 'cancelled_by_business');
    const lt = await text(lc.id, ry('2030-01-05 12:00'));
    assert.match(lt.body, /مجموعة، ٢/);
    assert.match(lt.body, /١:٣٠ م/);

    // the customer's own cancel tells the business about each person, as before
    const other = await group(CUST_G, d('13:00'), [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')]);
    await db.query('delete from notifications');
    await setStatus(CUST_G, (await rowsOf(other))[0].id, 'cancelled_by_customer');
    assert.equal(await toOwner(other, 'cancelled_by_customer'), 2);
    assert.deepEqual(await toBooker(other), {});
  } finally { await reset(); }
});

test('reviews: one review request and one review per group', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Sara')]);
    for (const r of await rowsOf(gid)) {
      await toPast(r.id);
      await setStatus(F.OWNER2, r.id, 'completed');
    }
    const requests = await noteOf(gid, 'review_request');
    assert.equal(requests.length, 1);
    assert.ok(await text(requests[0].id, new Date()));

    // listed once: the group's first person's row
    const first = (await db.query('select id from bookings where group_id = $1 order by starts_at, id limit 1', [gid])).rows[0].id;
    const ids = new Set((await rowsOf(gid)).map(r => r.id));
    const listed = (await as(db, CUST_G, 'select my_reviewable_bookings() id')).rows.map(r => r.id).filter(id => ids.has(id));
    assert.deepEqual(listed, [first]);

    // a review on any person's row is the group's review
    const other = [...ids].find(id => id !== first);
    await as(db, CUST_G, 'select submit_review($1, 5, $2)', [other, 'ممتاز']);
    await expectCode(as(db, CUST_G, 'select submit_review($1, 4)', [first]), 'already_reviewed');
    assert.ok(!(await as(db, CUST_G, 'select my_reviewable_bookings() id')).rows.some(r => ids.has(r.id)));
    assert.equal(await text(requests[0].id, new Date()), undefined);
    assert.equal((await db.query('select count(*)::int c from reviews')).rows[0].c, 1);
  } finally { await reset(); }
});

test('packages: a guest in a group never uses the booker\'s package', async () => {
  try {
    await groupsOn();
    const pkg = (await db.query(`insert into packages (business_id, phone, person_name, service_id, sessions_total, created_at)
      values ($1, $2, 'Customer G', $3, 5, now() - interval '1 day') returning id`, [F.SALON, G_PHONE, F.MAKEUP])).rows[0].id;
    const gid = await group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Sara')]);
    const rows = await rowsOf(gid);
    for (const r of rows) {
      await toPast(r.id);
      await setStatus(F.OWNER2, r.id, 'completed');
    }
    const used = async () => (await db.query('select sessions_used from packages where id = $1', [pkg])).rows[0].sessions_used;
    assert.equal(await used(), 1);
    const uses = (await db.query('select booking_id from package_uses where package_id = $1', [pkg])).rows.map(r => r.booking_id);
    assert.deepEqual(uses, [rows.find(r => r.for_self).id]);

    // a group of guests uses nothing
    const guests = await group(CUST_G, d('15:30'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')]);
    for (const r of await rowsOf(guests)) {
      await toPast(r.id, 2);
      await setStatus(F.OWNER2, r.id, 'completed');
    }
    assert.equal(await used(), 1);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- review fixes
test('the client list: the booker once per group visit under their own name, no guest under the booker\'s number', async () => {
  try {
    await groupsOn();
    await group(CUST_G, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Zainab')]);
    // guests only: the booker is not one of the people, so nobody here is a client (the guests have no number of their own)
    await group(CUST_H, d('19:30'), [P(F.MAKEUP, 'female', 'Mona'), P(F.MAKEUP, 'female', 'Dana')], 'sequence');
    const clients = (await as(db, F.OWNER2, 'select * from business_clients($1)', [F.SALON])).rows;
    assert.deepEqual(clients.map(c => [c.phone, c.name, c.upcoming, c.visits]), [[G_PHONE, 'Customer G', 1, 0]]);
    assert.deepEqual((await as(db, F.OWNER2, 'select * from business_clients($1, $2)', [F.SALON, 'Zainab'])).rows, []);
  } finally { await reset(); }
});

test('one after another waits out a prayer: three people get afternoon times; a single booking is unchanged', async () => {
  try {
    await groupsOn();
    const three = [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama'), P(F.MAKEUP, 'female', 'Dana')];
    assert.deepEqual(await slots(three, 'sequence'),
      times(['13:00', '13:30', '14:00', '15:30', '16:00', '16:30', '18:00']));
    // the second person would meet asr at 14:15, the third maghrib at 16:45: each starts when the prayer ends
    const gid = await group(CUST_G, d('13:00'), three, 'sequence');
    const rows = await rowsOf(gid);
    assert.deepEqual(rows.map(r => [r.person_name, r.starts_at, r.ends_at, r.busy_until]), [
      ['Reem', at(d('13:00')), at(d('14:00')), at(d('14:15'))],
      ['Lama', at(d('15:30')), at(d('16:30')), at(d('16:45'))],
      ['Dana', at(d('18:00')), at(d('19:00')), at(d('19:15'))]]);
    // single bookings: the same times as before
    await db.query('delete from bookings'); await db.query('delete from booking_groups');
    assert.deepEqual((await slotsOn(F.MAKEUP)).map(s => s.slot_start.getTime()),
      times(['13:00', '13:30', '14:00', '15:30', '16:00', '16:30', '18:00', '19:30', '20:00', '20:30', '21:00', '21:30']));

    // Friday: the wait is the Jumu'ah length (60 minutes here), not the daily 30
    for (const s of [F.ARTIST, F.ARTIST2]) {
      await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time) values ($1, '2030-01-11', '10:00', '23:00')`, [s]);
    }
    const fri = await group(CUST_G, '2030-01-11 10:30', [P(F.MAKEUP, 'female', 'Reem'), P(F.MAKEUP, 'female', 'Lama')],
      'sequence');
    assert.deepEqual((await rowsOf(fri)).map(r => r.starts_at), [at('2030-01-11 10:30'), at('2030-01-11 13:00')]);
  } finally {
    await db.query('delete from shift_overrides where staff_id in ($1, $2)', [F.ARTIST, F.ARTIST2]);
    await reset();
  }
});

test('together: the most constrained people are matched first, so an impossible group is answered fast', async (t) => {
  // helper: per person, the staff who can take them; the answer comes back in the people's order
  const assign = async sets => (await db.query('select _group_assign($1::jsonb) as a', [JSON.stringify(sets)])).rows[0].a;
  const ids = Array.from({ length: 12 }, (_, i) => `00000000-0000-0000-0000-0000000001${String(i).padStart(2, '0')}`);
  const [A, B, C] = ids;
  assert.deepEqual(await assign([[A, B], [A]]), [B, A]);
  // the person with fewer choices picks first and gets their first choice
  assert.deepEqual(await assign([[A, B, C], [A, B]]), [B, A]);
  assert.deepEqual(await assign([[A, B], [A, B]]), [A, B]);
  assert.equal(await assign([ids, ids, ids, ids, [A], [A]]), null);
  assert.equal(await assign([[A], []]), null);

  // the reviewer's case: twelve make-up artists, a service only one of them does, four plus two people together
  const added = [];
  try {
    await groupsOn();
    const solo = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price)
      values ($1, $2, 'Solo', 30, 100) returning id`, [F.SALON, F.SALON_SECTION])).rows[0].id;
    added.push(['services', solo]);
    await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [F.ARTIST, solo]);
    for (let i = 0; i < 10; i++) {
      const id = (await db.query(`insert into staff (business_id, section_id, name, gender, show_photo)
        values ($1, $2, $3, 'female', false) returning id`, [F.SALON, F.SALON_SECTION, 'Extra ' + i])).rows[0].id;
      added.push(['staff', id]);
      await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '13:00', '23:00')`, [id]);
      await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [id, F.MAKEUP]);
    }
    const mk = P(F.MAKEUP, 'female'), so = P(solo, 'female');
    // the fastest of three runs, so a moment when the machine is busy (other test files run alongside) does not decide it
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      assert.deepEqual(await slots([mk, mk, mk, mk, so, so]), []);
      runs.push(performance.now() - t0);
    }
    const took = Math.round(Math.min(...runs));
    t.diagnostic(`impossible group of six: fastest ${took} ms of ${runs.map(Math.round).join(', ')}`);
    // about 2.2 s before this fix and 0.15 s after (PGlite, alone); the bound leaves room for a busy machine
    assert.ok(took < 1000, `took ${took} ms`);
    // still a real answer when it fits: one of them for the solo service, five others for make-up
    assert.ok((await slots([mk, mk, mk, mk, mk, so])).includes(ms(d('13:00'))));
  } finally {
    await reset();
    for (const [t, id] of added.reverse()) await db.query(`delete from ${t} where id = $1`, [id]);
  }
});

// ---------------------------------------------------------------- privileges and account deletion
test('privileges: group_slots and create_group_booking for clients, helpers for nobody', async () => {
  const can = async (role, sig) => (await db.query(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`,
    [role, sig])).rows[0].ok;
  for (const sig of ['group_slots(uuid,jsonb,date,text)', 'create_group_booking(uuid,timestamptz,text,jsonb,text)']) {
    assert.equal(await can('anon', sig), sig.startsWith('group_slots'), `anon ${sig}`); // group_slots is browsing; booking is signed-in only (Plan 53)
    assert.equal(await can('authenticated', sig), true, `authenticated ${sig}`);
    assert.equal(await can('public', sig), false, `public ${sig}`);
  }
  const helpers = (await db.query(`select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '\\_group%'`)).rows;
  assert.ok(helpers.length >= 1);
  for (const { sig } of helpers) for (const role of ['anon', 'authenticated', 'public']) {
    assert.equal(await can(role, sig), false, `${role} ${sig}`);
  }
});

test('deleting an account that booked a group still works', async () => {
  try {
    await groupsOn();
    const gid = await group(CUST_DEL, d('13:00'), [SELF(F.MAKEUP), P(F.MAKEUP, 'female', 'Sister')]);
    await as(db, CUST_DEL, 'select delete_my_account()');
    assert.equal((await db.query('select booked_by from booking_groups where id = $1', [gid])).rows[0].booked_by, null);
    for (const r of await rowsOf(gid)) {
      assert.equal(r.status, 'cancelled_by_customer');
      assert.equal(r.booked_by, null);
      // the deleted booker's number went onto every person's row; it goes with the account
      assert.equal(r.person_phone, null, r.person_name);
    }
    const clients = (await as(db, F.OWNER2, 'select * from business_clients($1)', [F.SALON])).rows;
    assert.ok(!clients.some(c => c.phone === '+966500000099'));
  } finally { await reset(); }
});
