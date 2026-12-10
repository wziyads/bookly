import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, migrationFiles, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 18 (0042): polish after waves 2–3. No business-written free text in any customer SMS; notification dates carry
// the year (and in Arabic the Hijri date) when it is not this year; venue bookings keep the session name they were
// booked under; a business cannot cancel a booking that has ended.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const migration = prefix => readFileSync(
  new URL(`../migrations/${migrationFiles().find(f => f.startsWith(prefix))}`, import.meta.url), 'utf8');

await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);

// Free text a business could write: a link, a number and a come-on, in both languages.
const SPAM_AR = 'خصم ٥٠٪ واتساب 0551234567';
const SPAM_EN = 'Promo wa.me/x 0551234567';
const clean = s => !s.includes('0551234567') && !s.includes('wa.me') && !s.includes('واتساب') && !s.includes('خصم');

// An app booking at the barber's, straight into the table (the triggers queue its messages).
const book = async (start, o = {}) => (await one(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
     person_gender, source, starts_at, ends_at, busy_until, price, status, group_id)
   values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', $11, $9, $9::timestamptz + interval '30 minutes',
     $9::timestamptz + interval '30 minutes', 40, 'confirmed', $10) returning id`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, o.staff ?? F.S1, F.CUST_M, o.forSelf ?? true, o.name ?? 'Customer M',
   o.phone ?? '+966500000044', start, o.group ?? null, o.source ?? 'app'])).id;
const note = async (where, kind, channel, p) => (await one(
  `select id from notifications where ${where} = $1 and kind = $2 and channel = $3`, [p, kind, channel])).id;
const text = async (id, now) => (await rows('select title, body, open from _notif_text($1, $2)', [id, now])).map(r => ({ ...r, body: bare(r.body) }))[0];
const locale = l => db.query('update profiles set locale = $2 where id = $1', [F.CUST_M, l]);

// ------------------------------------------------------------------ a venue and a pet
const V_OWNER = uid(70);
await db.query('insert into auth.users (id) values ($1)', [V_OWNER]);
await db.query(`update profiles set full_name = 'Venue Owner' where id = $1`, [V_OWNER]);
const V = (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead)
   values ($1, 'venue', 'قاعة الريان', 'Al Rayyan Hall', $2, '1010000070', 'men', 'approved', 'hall', 36500) returning id`,
  [V_OWNER, F.BURAYDAH])).id;
const V_MEN = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [V])).id;
await as(db, V_OWNER, 'select save_venue_section($1, 300)', [V_MEN]);
const EVENING = (await as(db, V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5) as id',
  [V, 'سهرة', 'Evening', '19:00', '23:00'])).rows[0].id;
await as(db, V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [EVENING, V_MEN, 5000, 8000]);
const bookVenue = (who, date) => as(db, who, 'select create_venue_booking($1, $2::date, $3, $4::uuid[], $5) as id',
  [V, date, EVENING, [V_MEN], 50]).then(r => r.rows[0].id);
const renameSession = (ar, en) => as(db, V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5, true, $6)',
  [V, ar, en, '19:00', '23:00', EVENING]);
const vstatus = (who, id, st) => as(db, who, 'select set_venue_booking_status($1, $2)', [id, st]);
// A venue booking written straight into the tables, for times the booking function refuses (the past, today).
const rawVenue = async (start, end) => {
  const id = (await one(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name,
       person_phone, guests, total, session_name_ar, session_name_en)
     values ($1, $2, $3, ($4::timestamptz at time zone 'Asia/Riyadh')::date, $4, $5, 'confirmed', 'Customer M',
       '+966500000044', 10, 0, 'سهرة', 'Evening') returning id`, [V, EVENING, F.CUST_M, start, end])).id;
  await db.query(`insert into venue_booking_sections (booking_id, section_id, business_id, status, starts_at, ends_at, price)
    values ($1, $2, $3, 'confirmed', $4, $5, 0)`, [id, V_MEN, V, start, end]);
  return id;
};
const at = async expr => (await one(`select (${expr})::text as t`)).t;

const CAT = (await as(db, F.CUST_M, `insert into pets (name, species, size) values ('Misho', 'cat', 'small') returning id`))
  .rows[0].id;

// ------------------------------------------------------------------ 1. SMS without business-written text
test('no customer SMS carries a service, session or record name, in Arabic or English, for any kind', async () => {
  await db.query('update services set name_ar = $2, name_en = $3 where id = $1', [F.HAIRCUT, SPAM_AR, SPAM_EN]);
  // the English business name is not locked after approval (only the Arabic one is): the SMS use the Arabic name (review I1)
  const enNames = await rows('select id, name_en from businesses where id = any($1)', [[F.BARBER, V]]);
  await db.query('update businesses set name_en = $2 where id = any($1)', [[F.BARBER, V], SPAM_EN]);
  try {
    await db.query('update venue_sessions set name_ar = $2, name_en = $3 where id = $1', [EVENING, SPAM_AR, SPAM_EN]);
    await book(ry('2030-01-06 09:00'));
    await book(ry('2030-01-06 10:00'), { forSelf: false, phone: '+966500000077', name: 'ضيف' });
    const gid = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together')
      returning id`, [F.BARBER, F.CUST_M])).id;
    await book(ry('2030-01-06 11:00'), { forSelf: false, name: 'Sara', group: gid });
    await book(ry('2030-01-06 11:00'), { forSelf: false, name: 'Huda', group: gid, staff: F.S2 });
    const gone = await book(ry('2030-01-06 12:00'));
    await as(db, F.OWNER, `select set_booking_status($1, 'cancelled_by_business')`, [gone]);
    await bookVenue(F.CUST_M, '2030-01-08');
    const vGone = await bookVenue(F.CUST_M, '2030-01-09');
    await vstatus(V_OWNER, vGone, 'cancelled_by_business');
    const rec = (await one(`insert into pet_records (pet_id, kind, name, given_on, next_due) values ($1, 'vaccine', $2,
      '2026-01-01', '2030-01-08') returning id`, [CAT, SPAM_AR])).id;
    await db.query('select enqueue_pet_reminders($1)', ['2030-01-01']);

    // Every SMS queued, rendered at its own time (what is still true: not a cancelled booking's confirmation), in each
    // language: never the business's words.
    const sms = await rows(`select id, kind::text, send_after, pet_record_id, venue_booking_id is not null as venue
      from notifications where channel = 'sms'`);
    const kinds = new Set();
    for (const l of ['ar', 'en']) {
      await locale(l);
      for (const n of sms) {
        const t = await text(n.id, n.pet_record_id ? '2030-01-01T09:00:00+03:00' : n.send_after);
        if (!t) continue;
        assert.ok(clean(t.body), `${l} ${n.kind}: ${t.body}`);
        kinds.add(`${n.venue ? 'venue ' : ''}${n.kind}`);
      }
    }
    assert.deepEqual([...kinds].sort(), ['booking_confirmed', 'cancelled_by_business', 'guest_booked', 'pet_due_7d',
      'reminder_24h', 'reminder_2h', 'venue booking_confirmed', 'venue cancelled_by_business', 'venue reminder_24h']);
    // ... and every push still names it, as before
    const push = await rows(`select id, send_after, pet_record_id from notifications where channel = 'push'
      and kind in ('booking_confirmed', 'reminder_24h', 'reminder_2h', 'cancelled_by_business', 'pet_due_7d')
      and (booking_id is null or booking_id not in (select id from bookings where group_id is not null))`);
    let shown = 0;
    for (const n of push) {
      const t = await text(n.id, n.pet_record_id ? '2030-01-01T09:00:00+03:00' : n.send_after);
      if (!t) continue;
      assert.ok(!clean(t.body), t.body);
      shown += 1;
    }
    assert.ok(shown >= 8, String(shown));
    assert.ok(rec);
  } finally {
    await locale('ar');
    for (const b of enNames) await db.query('update businesses set name_en = $2 where id = $1', [b.id, b.name_en]);
    await db.query(`update services set name_ar = 'Haircut', name_en = '' where id = $1`, [F.HAIRCUT]);
    await db.query(`update venue_sessions set name_ar = 'سهرة', name_en = 'Evening' where id = $1`, [EVENING]);
    await db.exec('delete from notifications; delete from bookings; delete from booking_groups; delete from venue_bookings; delete from pet_records;');
  }
});

test('the ordinary booking SMS texts: the business, the day and the time; the pushes are unchanged', async () => {
  const eve = '2030-01-05T12:00:00+03:00'; // the day before, this year: the time words alone
  try {
    const self = await book(ry('2030-01-06 09:00'));
    const guest = await book(ry('2030-01-06 10:00'), { forSelf: false, phone: '+966500000077', name: 'ضيف' });
    const gid = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together')
      returning id`, [F.BARBER, F.CUST_M])).id;
    const g1 = await book(ry('2030-01-06 11:00'), { forSelf: false, name: 'Sara', group: gid });
    await book(ry('2030-01-06 11:00'), { forSelf: false, name: 'Huda', group: gid, staff: F.S2 });
    const gone = await book(ry('2030-01-06 12:00'));
    await as(db, F.OWNER, `select set_booking_status($1, 'cancelled_by_business')`, [gone]);
    const b = (id, kind, ch = 'sms') => note('booking_id', kind, ch, id);

    assert.equal((await text(await b(self, 'booking_confirmed'), eve)).body, 'تم تأكيد حجزك لدى Barber، غدًا ٩:٠٠ ص.');
    assert.equal((await text(await b(guest, 'guest_booked'), eve)).body, 'حجز لك Customer M موعدًا لدى Barber، غدًا ١٠:٠٠ ص.');
    assert.equal((await text(await b(self, 'reminder_24h'), ry('2030-01-05 09:00'))).body, 'تذكير: موعدك غدًا ٩:٠٠ ص لدى Barber.');
    assert.equal((await text(await b(self, 'reminder_2h'), ry('2030-01-06 07:00'))).body, 'تذكير: موعدك اليوم ٩:٠٠ ص لدى Barber.');
    assert.equal((await text(await b(gone, 'cancelled_by_business'), eve)).body, 'أُلغي حجزك لدى Barber غدًا ١٢:٠٠ م. نعتذر عن ذلك.');
    // a group says it is a group (Bookly's words, not the business's)
    assert.equal((await text(await b(g1, 'booking_confirmed'), eve)).body, 'تم تأكيد حجزك: مجموعة، ٢ لدى Barber، غدًا ١١:٠٠ ص.');
    // the push, as before
    assert.equal((await text(await b(self, 'booking_confirmed', 'push'), eve)).body, 'تم تأكيد حجزك: Haircut لدى Barber، غدًا ٩:٠٠ ص.');
    assert.equal((await text(await b(self, 'reminder_2h', 'push'), ry('2030-01-06 07:00'))).body,
      'تذكير: موعدك اليوم ٩:٠٠ ص لدى Barber (Haircut).');
    assert.equal((await text(await b(gone, 'cancelled_by_business', 'push'), eve)).body,
      'أُلغي حجزك لدى Barber غدًا ١٢:٠٠ م (Haircut). نعتذر عن ذلك.');

    await locale('en');
    assert.equal((await text(await b(self, 'booking_confirmed'), eve)).body, 'Booking confirmed at Barber, Tomorrow 9:00 AM.');
    assert.equal((await text(await b(self, 'reminder_24h'), ry('2030-01-05 09:00'))).body,
      'Reminder: your appointment is Tomorrow 9:00 AM at Barber.');
    assert.equal((await text(await b(gone, 'cancelled_by_business'), eve)).body,
      'Barber cancelled your booking Tomorrow 12:00 PM. Sorry about that.');
    assert.equal((await text(await b(g1, 'booking_confirmed'), eve)).body, 'Booking confirmed: group of 2 at Barber, Tomorrow 11:00 AM.');
    assert.equal((await text(await b(self, 'booking_confirmed', 'push'), eve)).body, 'Booking confirmed: Haircut at Barber, Tomorrow 9:00 AM.');
    assert.equal((await text(await b(self, 'reminder_24h', 'push'), ry('2030-01-05 09:00'))).body,
      'Reminder: your appointment is Tomorrow 9:00 AM at Barber (Haircut).');
    // the guest's SMS when the booker's name has no letters left
    await db.query(`update profiles set full_name = '0500000000' where id = $1`, [F.CUST_M]);
    assert.equal((await text(await b(guest, 'guest_booked'), eve)).body, 'حُجز لك موعد لدى Barber، غدًا ١٠:٠٠ ص.');
  } finally {
    await locale('ar');
    await db.query(`update profiles set full_name = 'Customer M' where id = $1`, [F.CUST_M]);
    await db.exec('delete from notifications; delete from bookings; delete from booking_groups;');
  }
});

// ------------------------------------------------------------------ 2. the year in notification dates
const old = (() => {
  const src = migration('0027');
  const from = src.indexOf('create function _notif_when(');
  return src.slice(from, src.indexOf('end $$;', from) + 'end $$;'.length).replace('_notif_when(', '_notif_when_0027(');
})();
await db.exec(old);
const when = async (at, l, now) => (await one('select _notif_when($1::timestamptz, $2, $3::timestamptz) w', [at, l, now])).w;
const NOWS = ['2026-01-01T00:30:00+03:00', '2026-06-15T12:00:00+03:00', '2026-11-22T09:00:00+03:00',
  '2026-12-31T23:30:00+03:00', '2030-03-01T08:00:00+03:00'];

test("this year's dates read exactly as before: today, tomorrow, a weekday, the date", async () => {
  const r = await one(
    `select count(*)::int as n, count(*) filter (where a is distinct from b)::int as diff,
            min(case when a is distinct from b then at::text || ' ' || loc || ': ' || a || ' / ' || b end) as first
       from unnest($1::timestamptz[]) nw
       cross join lateral generate_series(date_trunc('year', nw at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh',
                                          (date_trunc('year', nw at time zone 'Asia/Riyadh') + interval '1 year')
                                            at time zone 'Asia/Riyadh' - interval '1 minute',
                                          interval '5 hours 17 minutes') at
       cross join unnest(array['ar', 'en']) loc
       cross join lateral (select _notif_when(at, loc, nw) a, _notif_when_0027(at, loc, nw) b) x`, [NOWS]);
  assert.ok(r.n > 15000, String(r.n));
  assert.equal(r.diff, 0, r.first);
  // the examples of 0027, unchanged
  const now = '2026-11-22T06:00:00Z';
  assert.equal(await when('2026-11-22T13:00:00Z', 'ar', now), 'اليوم ٤:٠٠ م');
  assert.equal(await when('2026-11-23T07:00:00Z', 'ar', now), 'غدًا ١٠:٠٠ ص');
  assert.equal(await when('2026-11-26T06:00:00Z', 'ar', now), 'الخميس ٩:٠٠ ص');
  assert.equal(await when('2026-12-06T06:00:00Z', 'ar', now), 'الأحد ٦ ديسمبر ٩:٠٠ ص');
  assert.equal(await when('2026-12-06T06:00:00Z', 'en', now), 'Sunday 6 December 9:00 AM');
});

test('another year: the year, and in Arabic the Hijri date as the app shows it', async () => {
  const now = '2026-11-22T06:00:00Z';
  assert.equal(await when('2027-03-10T17:00:00Z', 'ar', now), 'الأربعاء ١٠ مارس ٢٠٢٧ (٢ شوال ١٤٤٨ هـ) ٨:٠٠ م');
  assert.equal(await when('2027-03-10T17:00:00Z', 'en', now), 'Wednesday 10 March 2027 8:00 PM');
  assert.equal(await when('2025-12-31T06:00:00Z', 'en', now), 'Wednesday 31 December 2025 9:00 AM');
  assert.equal(await when('2030-01-06T06:00:00Z', 'ar', now), 'الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص');
  // within the coming week the day words stay, across the new year too
  const dec29 = '2026-12-29T09:00:00+03:00';
  assert.equal(await when('2027-01-01T10:00:00+03:00', 'ar', dec29), 'الجمعة ١٠:٠٠ ص');
  assert.equal(await when('2027-01-05T10:00:00+03:00', 'ar', dec29), 'الثلاثاء ٥ يناير ٢٠٢٧ (٢٧ رجب ١٤٤٨ هـ) ١٠:٠٠ ص');
  assert.equal(await when('2027-01-01T10:00:00+03:00', 'en', '2026-12-31T23:00:00+03:00'), 'Tomorrow 10:00 AM');
  // the year is Riyadh's: 22:30 UTC on 31 December is already the new year there
  assert.equal(await when('2026-12-31T22:30:00Z', 'en', '2026-11-22T06:00:00Z'), 'Friday 1 January 2027 1:30 AM');
  // beyond the Hijri table: the Gregorian year alone
  assert.equal(await when('2070-01-01T06:00:00Z', 'ar', now), 'الأربعاء ١ يناير ٢٠٧٠ ٩:٠٠ ص');

  // every other-year date in two years either side: the old text with the year (and the Hijri date) after the month
  const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
  const ar = s => s.replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  for (const nw of NOWS) {
    const list = await rows(
      `select at, loc, _notif_when(at, loc, $1) a, _notif_when_0027(at, loc, $1) b,
              ((at at time zone 'Asia/Riyadh')::date)::text as day
         from generate_series($1::timestamptz - interval '2 years', $1::timestamptz + interval '2 years', interval '61 hours') at
         cross join unnest(array['ar', 'en']) loc
        where extract(year from at at time zone 'Asia/Riyadh') <> extract(year from $1::timestamptz at time zone 'Asia/Riyadh')
          and ((at at time zone 'Asia/Riyadh')::date - ($1::timestamptz at time zone 'Asia/Riyadh')::date) not between 0 and 6`,
      [nw]);
    assert.ok(list.length > 500, String(list.length));
    for (const r of list) {
      const y = r.day.slice(0, 4);
      const want = r.loc === 'en'
        ? r.b.replace(/^(\S+ \S+ \S+) /, `$1 ${y} `)
        : r.b.replace(/^(\S+ \S+ \S+) /, `$1 ${ar(y)} (${hijri.format(new Date(`${r.day}T12:00:00Z`)).replace(/[،,]/g, '')}) `);
      assert.equal(r.a, want, `${nw} ${r.day} ${r.loc}`);
    }
  }
});

test('the Hijri dates are Umm al-Qura, as the app formats them, day by day', async () => {
  const n = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  const list = await rows(
    `select g.day::date::text as day, h.y, h.m, h.d from generate_series('2018-09-11'::date, '2058-06-21'::date, interval '1 day') g(day)
       cross join lateral _hijri_parts(g.day::date) h`);
  assert.ok(list.length > 14000);
  for (const r of list) {
    const p = n.formatToParts(new Date(`${r.day}T12:00:00Z`));
    const g = t => Number(p.find(x => x.type === t).value);
    assert.deepEqual([r.y, r.m, r.d], [g('year'), g('month'), g('day')], r.day);
  }
  for (const out of ['2018-09-10', '2058-06-22', '1990-01-01']) {
    assert.deepEqual(await one('select * from _hijri_parts($1::date)', [out]), { y: null, m: null, d: null }, out);
  }
});

// ------------------------------------------------------------------ 3. venue bookings keep their session name
test('a renamed venue session leaves earlier bookings their names, in both reads and the push', async () => {
  try {
    const id = await bookVenue(F.CUST_M, '2030-01-08');
    assert.deepEqual(await one('select session_name_ar, session_name_en from venue_bookings where id = $1', [id]),
      { session_name_ar: 'سهرة', session_name_en: 'Evening' });
    await renameSession('سهرة الصيف', 'Summer evening');
    const mine = (await as(db, F.CUST_M, 'select id, session_name_ar, session_name_en from my_venue_bookings()')).rows;
    assert.deepEqual(mine, [{ id, session_name_ar: 'سهرة', session_name_en: 'Evening' }]);
    const theirs = (await as(db, V_OWNER, 'select id, session_name_ar, session_name_en from business_venue_bookings($1, $2, $3)',
      [V, '2030-01-01T00:00:00+03:00', '2030-02-01T00:00:00+03:00'])).rows;
    assert.deepEqual(theirs, [{ id, session_name_ar: 'سهرة', session_name_en: 'Evening' }]);
    const push = await note('venue_booking_id', 'booking_confirmed', 'push', id);
    const jan3 = '2030-01-03T12:00:00+03:00';
    assert.equal((await text(push, jan3)).body, 'تم تأكيد حجزك: سهرة لدى قاعة الريان، الثلاثاء ٧:٠٠ م.');
    await locale('en');
    assert.equal((await text(push, jan3)).body, 'Booking confirmed: Evening at Al Rayyan Hall, Tuesday 7:00 PM.');
    const nb = await note('venue_booking_id', 'new_booking', 'push', id);
    assert.equal((await text(nb, jan3)).body, 'Customer M: سهرة، الثلاثاء ٧:٠٠ م.');
    // a booking made after the rename is under the new name; no English name falls back to the Arabic one
    const later = await bookVenue(F.CUST_M, '2030-01-09');
    await renameSession('سهرة الشتاء', '');
    const third = await bookVenue(F.CUST_M, '2030-01-10');
    const names = (await as(db, F.CUST_M, 'select id, session_name_ar, session_name_en from my_venue_bookings()')).rows;
    assert.deepEqual(names, [{ id, session_name_ar: 'سهرة', session_name_en: 'Evening' },
      { id: later, session_name_ar: 'سهرة الصيف', session_name_en: 'Summer evening' },
      { id: third, session_name_ar: 'سهرة الشتاء', session_name_en: '' }]);
    assert.equal((await text(await note('venue_booking_id', 'booking_confirmed', 'push', third), '2030-01-05T12:00:00+03:00')).body,
      'Booking confirmed: سهرة الشتاء at Al Rayyan Hall, Thursday 7:00 PM.');
  } finally {
    await locale('ar');
    await renameSession('سهرة', 'Evening');
    await db.exec('delete from notifications; delete from venue_bookings;');
  }
});

test('on top of the live schema (0041), 0042 names the venue bookings already made after their session', async () => {
  const live = await makeDb({ before: '0042' });
  const [owner, cust] = [uid(80), uid(81)];
  for (const u of [owner, cust]) await live.query('insert into auth.users (id) values ($1)', [u]);
  const city = (await live.query(`select id from cities where slug = 'buraydah'`)).rows[0].id;
  const biz = (await live.query(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status)
     values ($1, 'venue', 'قاعة', $2, '1010000080', 'men', 'approved') returning id`, [owner, city])).rows[0].id;
  const session = async (ar, en) => (await live.query(
    `insert into venue_sessions (business_id, name_ar, name_en, start_time, end_time) values ($1, $2, $3, '19:00', '23:00')
     returning id`, [biz, ar, en])).rows[0].id;
  const [s1, s2] = [await session('سهرة', 'Evening'), await session('غداء', '')];
  const booking = async (s, day) => (await live.query(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, person_name, guests, total)
     values ($1, $2, $3, $4::date, $4::date + time '19:00', $4::date + time '23:00', 'x', 10, 0) returning id`,
    [biz, s, cust, day])).rows[0].id;
  const [k1, k2] = [await booking(s1, '2030-01-08'), await booking(s2, '2030-01-09')];
  await live.exec(migration('0042'));
  const names = (await live.query('select id, session_name_ar, session_name_en from venue_bookings order by event_date')).rows;
  assert.deepEqual(names, [{ id: k1, session_name_ar: 'سهرة', session_name_en: 'Evening' },
    { id: k2, session_name_ar: 'غداء', session_name_en: '' }]);
  await live.close();
});

// ------------------------------------------------------------------ 4. no cancellation of a finished booking
test('the venue cannot cancel a booking after its end; under way it still can', async () => {
  try {
    const ended = await rawVenue(await at(`now() - interval '6 hours'`), await at(`now() - interval '1 hour'`));
    await expectCode(vstatus(V_OWNER, ended, 'cancelled_by_business'), 'too_late');
    assert.equal((await one('select status::text from venue_bookings where id = $1', [ended])).status, 'confirmed');
    assert.equal((await rows(`select 1 from notifications where venue_booking_id = $1 and kind = 'cancelled_by_business'`, [ended])).length, 0);
    // it can still be marked
    await vstatus(V_OWNER, ended, 'completed');
    const now = await rawVenue(await at(`now() - interval '1 hour'`), await at(`now() + interval '3 hours'`));
    await vstatus(V_OWNER, now, 'cancelled_by_business');
    assert.equal((await one('select status::text from venue_bookings where id = $1', [now])).status, 'cancelled_by_business');
  } finally { await db.exec('delete from notifications; delete from venue_bookings;'); }
});

test('the business cannot cancel an ordinary booking after its end; under way or ahead it still can', async () => {
  const setStatus = (who, id, st) => as(db, who, 'select set_booking_status($1, $2)', [id, st]);
  try {
    const ended = await book(await at(`now() - interval '2 hours'`));
    await expectCode(setStatus(F.OWNER, ended, 'cancelled_by_business'), 'too_late');
    await expectCode(setStatus(F.STAFF_USER, ended, 'cancelled_by_business'), 'too_late');
    assert.equal((await one('select status::text from bookings where id = $1', [ended])).status, 'confirmed');
    await setStatus(F.STAFF_USER, ended, 'no_show');
    const under = await book(await at(`now() - interval '10 minutes'`), { staff: F.S2 });
    await setStatus(F.OWNER, under, 'cancelled_by_business');
    const ahead = await book(ry('2030-01-06 09:00'));
    await setStatus(F.STAFF_USER, ahead, 'cancelled_by_business');
    // a walk-in entered by mistake can still be removed after its time: no customer is told of it (review I2)
    const walkIn = await book(await at(`now() - interval '70 minutes'`), { source: 'walk_in', staff: F.S2 });
    await setStatus(F.OWNER, walkIn, 'cancelled_by_business');
    assert.equal((await one('select status::text from bookings where id = $1', [walkIn])).status, 'cancelled_by_business');
    assert.deepEqual((await rows('select status::text from bookings where id = any($1) order by starts_at', [[ended, under, ahead]]))
      .map(r => r.status), ['no_show', 'cancelled_by_business', 'cancelled_by_business']);
  } finally { await db.exec('delete from notifications; delete from bookings;'); }
});

test('0042 sets a short lock timeout before it touches a table, so a push never stalls the app behind a lock', async () => {
  const sql = migration('0042');
  const timeout = sql.search(/^set lock_timeout = '5s';$/m);
  const firstAlter = sql.search(/^alter table /m);
  assert.ok(timeout >= 0 && firstAlter > timeout, `lock_timeout at ${timeout}, first alter at ${firstAlter}`);
});

test('privileges: the Hijri helper is internal; the redefined functions keep theirs', async () => {
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') as ok`, [role, sig])).ok;
  for (const role of ['anon', 'authenticated', 'public']) {
    for (const sig of ['_hijri_parts(date)', '_notif_when(timestamptz,text,timestamptz)', '_notif_text(uuid,timestamptz)']) {
      assert.equal(await can(role, sig), false, `${role} ${sig}`);
    }
  }
  for (const sig of ['set_booking_status(uuid,booking_status)', 'set_venue_booking_status(uuid,booking_status)',
    'create_venue_booking(uuid,date,uuid,uuid[],int,jsonb,uuid,text,numeric)', 'my_venue_bookings(boolean,int,int)',
    'business_venue_bookings(uuid,timestamptz,timestamptz,boolean)']) {
    assert.deepEqual([await can('anon', sig), await can('authenticated', sig), await can('public', sig)], [false, true, false], sig);
  }
  assert.deepEqual((await one(`select proconfig from pg_proc where oid = '_hijri_parts(date)'::regprocedure`)).proconfig,
    ['search_path=public']);
});
