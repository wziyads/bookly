import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 58 (0070): a push or SMS whose text holds a name in the other language reads in the right order. A phone takes a
// text's direction from its first letter, so a text that starts with a name of the other language gets one mark first
// (U+200E for English, U+200F for Arabic), and a name or free text with letters of the other language is wrapped in
// U+2068 ... U+2069. Nothing else changes: with those four characters taken out, every text and every case where no text
// is sent is byte-identical to 0069's, which is loaded here under another name and compared over a large matrix of rows.
const LRM = '\u200E', RLM = '\u200F', FSI = '\u2068', PDI = '\u2069';
const MARKS = LRM + RLM + FSI + PDI;
const db = await makeDb();
const F = await seedFixture(db);
const old = readFileSync(new URL('../migrations/0069_waiting.sql', import.meta.url), 'utf8');
const start = old.indexOf('create or replace function _notif_text(');
assert.ok(start > 0);
const fn = old.slice(start, old.indexOf('end $$;', start) + 'end $$;'.length);
await db.exec(fn.replace('function _notif_text(', 'function _notif_text_0069('));

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { AR: uid(901), EN: uid(902), EN_ADMIN: uid(903), AR_ADMIN: uid(904), B1: uid(911), B2: uid(912), B3: uid(913), B4: uid(914),
  B5: uid(915), OWNER_P: uid(920) };
const users = [
  ['AR', 'Ali Customer', 'ar'], ['EN', 'Emma Customer', 'en'], ['EN_ADMIN', 'Admin En', 'en'], ['AR_ADMIN', 'Admin Ar', 'ar'],
  ['B1', 'Sara', 'ar'], ['B2', 'Sara 123 http://x.co now', 'ar'], ['B3', '1234 5678', 'ar'], ['B4', 'سارة محمد', 'ar'],
  ['B5', 'Omar عمر', 'en'], ['OWNER_P', 'Pet Owner', 'en'],
];
for (const [k] of users) await db.query('insert into auth.users (id) values ($1)', [U[k]]);
for (const [k, name, loc] of users) await db.query('update profiles set full_name = $2, locale = $3 where id = $1', [U[k], name, loc]);
await db.query('update profiles set is_admin = true where id = any($1)', [[U.EN_ADMIN, U.AR_ADMIN]]);
// The fixture's Arabic names are Latin text; the spa gets Arabic ones, so both languages are met in both columns.
await db.query(`update businesses set name_en = 'Spa EN', name_ar = 'سبا' where id = $1`, [F.SPA]);

// ---- services: Latin-only, Arabic-only, with an English name, mixed, a site visit
const svc = async (biz, sec, ar, en, kind = 'service') => (await one(
  `insert into services (business_id, section_id, name_ar, name_en, duration_min, price, kind) values ($1, $2, $3, $4, 30, $5, $6) returning id`,
  [biz, sec, ar, en, kind === 'service' ? 40 : 0, kind])).id;
const S = {
  HC: F.HAIRCUT, HC_EN: await svc(F.BARBER, F.BARBER_SECTION, 'قص شعر', 'Haircut EN'),
  HC_AR: await svc(F.BARBER, F.BARBER_SECTION, 'قص شعر ٢', ''),
  HC_MIX: await svc(F.BARBER, F.BARBER_SECTION, 'قص Fade', 'Fade قص'),
  SITE: await svc(F.BARBER, F.BARBER_SECTION, 'زيارة', 'Visit', 'site_visit'),
  MSG: await svc(F.SPA, F.SPA_M, 'تدليك', 'Massage EN'), MSG_AR: await svc(F.SPA, F.SPA_M, 'تدليك ٢', ''),
};
const STATUSES = ['pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_business'];
let day = 0;
const when = (h = 10) => new Date(Date.UTC(2030, 2, 1 + day, h - 3));
const mk = async ({ biz, sec, svcId, staff, st, name, by, group = null, hour = 10 }) => {
  const s = when(hour);
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source, booked_by,
       starts_at, ends_at, busy_until, price, status, group_id)
     values ($1, $2, $3, $4, $5, 'male', 'app', $6, $7, $8, $8, 30, $9, $10) returning id`,
    [biz, sec, svcId, staff, name, by, s, new Date(s.getTime() + 1800000), st, group])).id;
};
const BIZ = {
  barber: { biz: F.BARBER, sec: F.BARBER_SECTION, staff: F.S1 },
  spa: { biz: F.SPA, sec: F.SPA_M, staff: F.TM },
};
// A person's name in Arabic, in Latin, mixed, and digits only.
const names = ['Omar Q', 'عمر', 'John Smith', 'Omar عمر', '123', 'A'];
let i = 0;
const bookers = [U.B1, U.B2, U.B3, U.B4, U.B5];
for (const [b, s] of [['barber', 'HC'], ['barber', 'HC_EN'], ['barber', 'HC_AR'], ['barber', 'HC_MIX'], ['barber', 'SITE'], ['spa', 'MSG'], ['spa', 'MSG_AR']]) {
  for (const st of STATUSES) {
    day++;
    await mk({ ...BIZ[b], svcId: S[s], st, name: names[i % names.length], by: bookers[i % bookers.length] });
    i++;
  }
}
// groups: all confirmed, cancelled in part, all cancelled, mixed, a customer's cancel; on both businesses
const group = async (b, sts, svcId) => {
  day++;
  const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`,
    [BIZ[b].biz, U.B1])).id;
  let h = 10;
  const ids = [];
  for (const st of sts) ids.push(await mk({ ...BIZ[b], svcId, st, name: `P${h}`, by: U.B1, group: g, hour: h++ }));
  return ids;
};
for (const [b, s] of [['barber', S.HC], ['spa', S.MSG]]) {
  for (const sts of [
    ['confirmed', 'confirmed', 'confirmed'],
    ['cancelled_by_business', 'confirmed', 'confirmed'],
    ['cancelled_by_business', 'cancelled_by_business', 'cancelled_by_business'],
    ['cancelled_by_business', 'cancelled_by_business', 'completed'],
    ['cancelled_by_business', 'cancelled_by_business', 'confirmed', 'confirmed'],
    ['cancelled_by_customer', 'cancelled_by_customer', 'confirmed'],
    ['confirmed', 'no_show', 'completed'],
    ['cancelled_by_business', 'pending_payment'],
  ]) await group(b, sts, s);
}

// ---- venues: one with English names, one without
const venue = async (name_ar, name_en, cr) => (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type, max_days_ahead)
   values ($1, 'venue', $2, $3, $4, $5, 'both', 'approved', 'hall', 36500) returning id`, [F.OWNER2, name_ar, name_en, F.BURAYDAH, cr])).id;
const V1 = await venue('قاعة', 'Hall EN', '1010000081');
const V2 = await venue('Hall AR', '', '1010000082');
const vsession = async (biz, ar, en) => (await one(
  `insert into venue_sessions (business_id, name_ar, name_en, start_time, end_time) values ($1, $2, $3, '19:00', '23:00') returning id`,
  [biz, ar, en])).id;
const VS = { V1: [await vsession(V1, 'سهرة', 'Evening'), await vsession(V1, 'ليلية', '')], V2: [await vsession(V2, 'سهرة', 'Evening')] };
const vbooking = async (biz, ses, sesAr, sesEn, st, name, by) => {
  day++;
  const s = when(19);
  return (await one(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name, guests, total,
       session_name_ar, session_name_en) values ($1, $2, $3, '2030-03-01', $4, $5, $6, $7, 10, 0, $8, $9) returning id`,
    [biz, ses, by, s, new Date(s.getTime() + 14400000), st, name, sesAr, sesEn])).id;
};
let j = 0;
for (const [biz, ses, ar, en] of [[V1, VS.V1[0], 'سهرة', 'Evening'], [V1, VS.V1[1], 'ليلية', ''], [V2, VS.V2[0], 'سهرة', 'Evening'],
  [V2, VS.V2[0], 'سهرة قديمة', ''], [V2, VS.V2[0], 'Night', '']]) {
  for (const st of STATUSES) await vbooking(biz, ses, ar, en, st, names[j++ % names.length], bookers[j % bookers.length]);
}

// ---- reviews on a completed booking and a completed group member (review_request: no row once reviewed)
const done = (await db.query(`select id, group_id from bookings where status = 'completed' order by starts_at`)).rows;
const REV = [];
REV.push((await one(`insert into reviews (booking_id, business_id, author_id, rating) select id, business_id, $2, 5 from bookings where id = $1 returning id`,
  [done[0].id, U.B1])).id);
REV.push((await one(`insert into reviews (booking_id, business_id, author_id, rating) select id, business_id, $2, 4 from bookings where id = $1 returning id`,
  [done.find(d => d.group_id).id, U.B1])).id);
// ... and a review of a business that has an open report (review_reported renders a row), and one that has not
const toReport = done.find(d => !d.group_id && d.id !== done[0].id);
const REV3 = (await one(`insert into reviews (booking_id, business_id, author_id, rating) select id, business_id, $2, 3 from bookings where id = $1 returning id`,
  [toReport.id, U.B2])).id;
await db.query(`insert into review_reports (review_id, reporter_id, reason) values ($1, $2, 'other')`, [REV3, U.B3]);

// ---- extra businesses: every status, with and without an English name, in Arabic and in Latin
const bizList = [];
for (const [st, ar, en] of [['approved', 'منشأة', 'Biz EN'], ['approved', 'منشأة', ''], ['approved', 'Latin Biz', ''], ['approved', 'Latin Biz', 'Latin Biz EN'],
  ['approved', 'منشأة Mix', ''], ['pending', 'منشأة', 'Pend EN'], ['pending', 'منشأة', ''], ['pending', 'Pend Latin', ''],
  ['rejected', 'منشأة', 'Rej EN'], ['rejected', 'Rej Latin', ''], ['suspended', 'منشأة', 'Susp EN'], ['suspended', 'منشأة', '']]) {
  bizList.push((await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status)
     values ($1, 'barber', $2, $3, $4, '1010000090', 'men', $5) returning id`, [F.OWNER2, ar, en, F.BURAYDAH, st])).id);
}
bizList.push(F.BARBER, F.SPA, F.PENDING_BIZ);
// an open report on each approved one (business_reported renders a row)
await db.query(`insert into business_reports (business_id, reporter_id, reason) select id, null, 'other' from businesses where id = any($1) and status = 'approved'`, [bizList]);

// ---- pets: records due on 2030-06-10, one replaced by a later one; names in both languages
const pet = async (owner, name) => (await one(`insert into pets (owner_id, name, species, size) values ($1, $2, 'cat', 'small') returning id`, [owner, name])).id;
const PET1 = await pet(U.OWNER_P, 'Milo'), PET2 = await pet(U.AR, 'ميمي'), PET3 = await pet(U.AR, 'Rex ريكس');
const prec = async (petId, kind, name, due, given = '2026-01-01') => (await one(
  `insert into pet_records (pet_id, kind, name, given_on, next_due) values ($1, $2, $3, $4, $5) returning id`, [petId, kind, name, given, due])).id;
const PR = [];
for (const [p, k, n] of [[PET1, 'vaccine', 'Rabies'], [PET1, 'checkup', 'Annual'], [PET2, 'treatment', 'علاج'], [PET2, 'vaccine', 'تطعيم'],
  [PET2, 'checkup', 'فحص'], [PET1, 'treatment', 'Drops'], [PET2, 'treatment', 'Drops'], [PET3, 'vaccine', 'Rabies'], [PET3, 'checkup', 'فحص']]) {
  PR.push(await prec(p, k, n, '2030-06-10'));
}
PR.push(await prec(PET1, 'vaccine', 'Replaced', '2030-06-10'));
await prec(PET1, 'vaccine', 'Replaced', '2030-06-10', '2026-02-01');
PR.push(await prec(PET1, 'checkup', 'NoDue', null));

// ---- people waiting for a full day (waiting_open): services in both languages, owners of both languages
const waits = [];
for (const [user, service] of [[U.AR, S.HC], [U.AR, S.HC_EN], [U.AR, S.HC_AR], [U.AR, S.HC_MIX], [U.EN, S.HC], [U.EN, S.HC_EN], [U.EN, S.HC_AR],
  [U.EN, S.HC_MIX], [U.EN, S.MSG], [U.EN, S.MSG_AR], [U.AR, S.MSG], [U.AR, S.MSG_AR], [U.B5, S.HC_AR]]) {
  waits.push({ user, biz: service === S.MSG || service === S.MSG_AR ? F.SPA : F.BARBER,
    id: (await one(`insert into waiting_days (user_id, service_id, day, person_gender) values ($1, $2, '2030-06-10', 'male') returning id`, [user, service])).id });
}

// ---- the notifications, from every kind
await db.exec('delete from notifications');
const INS = `insert into notifications (kind, channel, user_id, booking_id, venue_booking_id, business_id, pet_record_id, data) `;
const KINDS = `unnest(enum_range(null::notification_kind)) k(k)`;
const CH = `(values ('push'), ('sms')) c(c)`;
const RECIP = `(select id from profiles where id in ('${U.AR}', '${U.EN}', '${U.EN_ADMIN}', '${U.AR_ADMIN}')) r(r)`;
await db.query(INS + `select k, c, r, b.id, null, b.business_id, null, '{}' from bookings b, ${KINDS}, ${CH}, ${RECIP}`);
await db.query(INS + `select k, c, r, null, v.id, v.business_id, null, '{}' from venue_bookings v, ${KINDS}, ${CH}, ${RECIP}`);
// a booking reference without the business, and neither
await db.query(INS + `select k, c, r, b.id, null, null, null, '{}' from bookings b, ${KINDS}, ${CH}, ${RECIP} where b.person_name = 'Omar Q'`);
await db.query(INS + `select k, c, r, null, null, bz, null, d::jsonb from unnest($1::uuid[]) bz, ${KINDS}, ${CH}, ${RECIP},
  unnest(array['{}', '{"note": "Missing papers"}', '{"note": "سبب"}', '{"note": "سبب Mixed note", "resubmitted": true}', '{"resubmitted": false}']) d`, [bizList]);
await db.query(INS + `select k, c, r, null, null, null, null, '{}' from ${KINDS}, ${CH}, ${RECIP}`);
await db.query(INS + `select k, c, null, null, null, null, null, '{}' from ${KINDS}, ${CH}`);
await db.query(INS + `select k, c, null, b.id, null, b.business_id, null, '{}' from bookings b, ${KINDS}, ${CH} where b.person_name = 'عمر'`);
// review_reported: with an open report and without, to admins of both languages
await db.query(INS + `select 'review_reported', c, r, null, null, null, null, jsonb_build_object('review_id', rv) from ${CH}, ${RECIP}, unnest($1::uuid[]) rv`,
  [[...REV, REV3]]);
// waiting_open: each request to its own person and to someone else, in each business
await db.query(INS + `select 'waiting_open', c, r, null, null, bz, null, jsonb_build_object('waiting', w) from ${CH}, ${RECIP}, unnest($1::uuid[], $2::uuid[]) x(w, bz)`,
  [waits.map(w => w.id), waits.map(w => w.biz)]);
for (const w of waits) {
  await db.query(INS + `values ('waiting_open', 'push', $1, null, null, $2, null, jsonb_build_object('waiting', $3::text))`, [w.user, w.biz, w.id]);
  await db.query(INS + `values ('waiting_open', 'sms', $1, null, null, $2, null, jsonb_build_object('waiting', $3::text))`, [w.user, w.biz, w.id]);
}
// one row per record, kind, channel and due date (a unique index): the day it is due goes to the pet's owner (a row in the
// owner's language), the other day rotates over other people and none (no row)
let rot = 0;
for (const p of PR) for (const k of ['pet_due_7d', 'pet_due_today']) for (const c of ['push', 'sms']) for (const d of ['2030-06-10', '2030-06-11']) {
  const r = d === '2030-06-10'
    ? (await one('select p.owner_id o from pet_records r join pets p on p.id = r.pet_id where r.id = $1', [p])).o
    : [U.OWNER_P, U.AR, null, U.EN, U.EN_ADMIN, U.AR_ADMIN][rot++ % 6];
  await db.query(INS + `values ($1, $2, $3, null, null, null, $4, jsonb_build_object('due', $5::text))`, [k, c, r, p, d]);
}
await db.query(INS + `select 'daily_agenda', c, r, null, null, bz, null, jsonb_build_object('day', d, 'count', n)
  from unnest($1::uuid[]) bz, ${CH}, ${RECIP}, unnest(array['2030-06-10', '2030-06-11']) d, unnest(array[0, 1, 2, 11, null]) n`, [bizList]);
await db.query(INS + `select 'daily_agenda', c, r, null, null, bz, null, '{}' from unnest($1::uuid[]) bz, ${CH}, ${RECIP}`, [bizList]);

// ---- the moments each notification is rendered at
await db.exec(`create table cases (nid uuid, p_now timestamptz)`);
const OFFS = `unnest(array[-960, -1, 1, 10, 27, 700]) o(o)`;
await db.query(`insert into cases select n.id, b.starts_at - o.o * interval '1 hour' from notifications n join bookings b on b.id = n.booking_id, ${OFFS}`);
await db.query(`insert into cases select n.id, v.starts_at - o.o * interval '1 hour' from notifications n join venue_bookings v on v.id = n.venue_booking_id, ${OFFS}`);
await db.query(`insert into cases select n.id, t from notifications n, unnest(array['2030-06-10T12:00:00+03', '2030-06-03T12:00:00+03', '2030-06-10T23:30:00Z', '2030-06-12T12:00:00+03']::timestamptz[]) t
  where n.booking_id is null and n.venue_booking_id is null`);
await db.query(`insert into cases select n.id, t from notifications n join bookings b on b.id = n.booking_id,
  unnest(array['2030-06-10T12:00:00+03']::timestamptz[]) t where b.person_name = 'عمر' and n.booking_id is not null and n.business_id is null`);

// ---------------------------------------------------------------- the two helpers
const iso = async (t, en) => (await one('select _bidi_iso($1::text, $2::boolean) v', [t, en])).v;
const line = async (t, en) => (await one('select _bidi_line($1::text, $2::boolean) v', [t, en])).v;

test('_bidi_iso wraps a name that has letters of the other language, and nothing else', async () => {
  assert.equal(await iso('سارة', true), FSI + 'سارة' + PDI);
  assert.equal(await iso('Omar عمر', true), FSI + 'Omar عمر' + PDI);
  assert.equal(await iso('John Smith', false), FSI + 'John Smith' + PDI);
  assert.equal(await iso('Café', false), FSI + 'Café' + PDI);
  assert.equal(await iso('سارة Smith', false), FSI + 'سارة Smith' + PDI);
  // the reader's own language, digits only, no letters, empty and null
  assert.equal(await iso('John Smith', true), 'John Smith');
  assert.equal(await iso('سارة', false), 'سارة');
  assert.equal(await iso('123', true), '123');
  assert.equal(await iso('١٢٣', false), '١٢٣');
  assert.equal(await iso('', true), '');
  assert.equal(await iso('- ( )', false), '- ( )');
  assert.equal(await iso(null, true), null);
  assert.equal(await iso(null, false), null);
});

test('_bidi_iso follows the app: the same Arabic and Latin letters, edge to edge', async () => {
  const arabic = [0x620, 0x64A, 0x66E, 0x6D3, 0x750, 0x77F, 0xFB50, 0xFDFF, 0xFE70, 0xFEFC];
  const latin = [0x41, 0x5A, 0x61, 0x7A, 0xC0, 0x24F];
  for (const c of arabic) {
    assert.equal(await iso(String.fromCodePoint(c), true), FSI + String.fromCodePoint(c) + PDI, `U+${c.toString(16)} is Arabic`);
    assert.equal(await iso(String.fromCodePoint(c), false), String.fromCodePoint(c));
  }
  for (const c of latin) {
    assert.equal(await iso(String.fromCodePoint(c), false), FSI + String.fromCodePoint(c) + PDI, `U+${c.toString(16)} is Latin`);
    assert.equal(await iso(String.fromCodePoint(c), true), String.fromCodePoint(c));
  }
  // just outside: not letters of either language
  for (const c of [0x61F, 0x660, 0x66D, 0x6D4, 0x74F, 0x780, 0xFB4F, 0xFE00, 0xFE6F, 0xFEFD, 0x40, 0x5B, 0x60, 0x7B, 0xBF, 0xD7, 0x250]) {
    const ch = String.fromCodePoint(c);
    // U+00D7 is inside the Latin range of the app (U+00C0-U+024F), so it counts as the app counts it
    const inLatin = c === 0xD7;
    assert.equal(await iso(ch, true), ch, `U+${c.toString(16)} is no Arabic letter`);
    assert.equal(await iso(ch, false), inLatin ? FSI + ch + PDI : ch, `U+${c.toString(16)} Latin?`);
  }
});

test('_bidi_line puts one mark first when the first letter is not the reader\'s language', async () => {
  assert.equal(await line(FSI + 'سارة' + PDI + ' cancelled your booking', true), LRM + FSI + 'سارة' + PDI + ' cancelled your booking');
  assert.equal(await line(FSI + 'John Smith' + PDI + ': ', false), RLM + FSI + 'John Smith' + PDI + ': ');
  assert.equal(await line('سارة cancelled', true), LRM + 'سارة cancelled');
  assert.equal(await line('12 John', false), RLM + '12 John');
  assert.equal(await line('«' + FSI + 'Omar' + PDI, false), RLM + '«' + FSI + 'Omar' + PDI);
});

test('_bidi_line leaves a text alone that starts in its own language, has no letter, or is null', async () => {
  assert.equal(await line('Booking cancelled: ' + FSI + 'سارة' + PDI, true), 'Booking cancelled: ' + FSI + 'سارة' + PDI);
  assert.equal(await line('أُلغي حجز ' + FSI + 'John' + PDI, false), 'أُلغي حجز ' + FSI + 'John' + PDI);
  assert.equal(await line('123 - 456', true), '123 - 456');
  assert.equal(await line('٣ ٤', false), '٣ ٤');
  assert.equal(await line('', true), '');
  assert.equal(await line('John', true), 'John');
  assert.equal(await line('سارة', false), 'سارة');
  assert.equal(await line(null, true), null);
  assert.equal(await line(null, false), null);
});

// ---------------------------------------------------------------- the same as 0069, apart from the marks
const COMPARE = `
  select n.kind::text kind, n.channel, c.p_now, o, w
    from cases c join notifications n on n.id = c.nid,
    lateral (select coalesce(jsonb_agg(to_jsonb(t)), '[]') o from _notif_text_0069(c.nid, c.p_now) t) a,
    lateral (select coalesce(jsonb_agg(to_jsonb(t)), '[]') w from _notif_text(c.nid, c.p_now) t) b`;

test('0070 _notif_text is 0069\'s with U+200E, U+200F, U+2068 and U+2069 added, and the same rows missing', async () => {
  const diffs = (await db.query(
    `select kind, channel, p_now, o, w from (${COMPARE}) q
      where o::text is distinct from translate(w::text, $1, '') limit 5`, [MARKS])).rows;
  assert.deepEqual(diffs, [], 'a notification text differs from 0069 by more than the four characters');
});

test('where no mark was needed the text is 0069\'s exactly, and marks were needed in a good share of the rest', async () => {
  const diffs = (await db.query(
    `select kind, channel, o, w from (${COMPARE}) q where w::text !~ ('[' || $1 || ']') and o is distinct from w limit 5`, [MARKS])).rows;
  assert.deepEqual(diffs, []);
  const s = await one(
    `select count(*)::int total, count(*) filter (where jsonb_array_length(w) > 0)::int rows,
            count(*) filter (where jsonb_array_length(w) > 0 and w::text !~ ('[' || $1 || ']'))::int plain,
            count(*) filter (where w::text ~ $2)::int lrm, count(*) filter (where w::text ~ $3)::int rlm,
            count(*) filter (where w::text ~ $4)::int isolated
       from (${COMPARE}) q`, [MARKS, LRM, RLM, FSI]);
  assert.ok(s.plain > 5000, `texts in the reader's own language stay as they are (${JSON.stringify(s)})`);
  assert.ok(s.lrm > 100 && s.rlm > 100 && s.isolated > 1000, `the matrix has English and Arabic texts that needed marks (${JSON.stringify(s)})`);
});

test('every column is compared: marks never reach the link, and a title is marked like a body', async () => {
  const bad = (await db.query(
    `select n.kind::text, t.* from cases c join notifications n on n.id = c.nid, lateral _notif_text(c.nid, c.p_now) t
      where t.open ~ ('[' || $1 || ']') or t.title ~ ('[' || $2 || ']') limit 5`, [MARKS, FSI + PDI])).rows;
  assert.deepEqual(bad, []);
});

test('the comparison covered every notification kind 0069 renders, with a row and with no row, in both languages and both channels', async () => {
  const stats = (await db.query(
    `select kind, count(*)::int total, count(*) filter (where jsonb_array_length(o) > 0)::int rows,
            count(*) filter (where jsonb_array_length(o) = 0)::int empty from (${COMPARE}) q group by 1`)).rows;
  const kinds = (await db.query(`select unnest(enum_range(null::notification_kind))::text k`)).rows.map(r => r.k);
  assert.ok(kinds.includes('waiting_open') && kinds.includes('review_reported') && kinds.includes('business_reported'));
  for (const k of kinds) {
    const s = stats.find(r => r.kind === k);
    assert.ok(s && s.rows > 0 && s.empty > 0, `${k}: needs cases with a row and with no row (${JSON.stringify(s)})`);
  }
  const texts = (await db.query(
    `select n.channel, p.locale, n.kind::text kind, (n.venue_booking_id is not null) venue, (n.booking_id is not null) ordinary
       from cases c join notifications n on n.id = c.nid join profiles p on p.id = n.user_id, lateral _notif_text_0069(c.nid, c.p_now) t`)).rows;
  const has = f => texts.some(f);
  for (const loc of ['ar', 'en']) for (const ch of ['push', 'sms']) {
    for (const venue of [false, true]) {
      for (const kind of ['booking_confirmed', 'reminder_24h', 'cancelled_by_business', 'new_booking', 'cancelled_by_customer']) {
        assert.ok(has(t => t.locale === loc && t.channel === ch && t.venue === venue && t.kind === kind), `${loc} ${ch} venue=${venue} ${kind}`);
      }
    }
    for (const kind of ['guest_booked', 'review_request', 'daily_agenda', 'business_approved', 'business_rejected', 'business_suspended',
      'business_pending', 'review_reported', 'business_reported', 'waiting_open', 'pet_due_7d', 'pet_due_today']) {
      assert.ok(has(t => t.locale === loc && t.channel === ch && t.kind === kind), `${loc} ${ch} ${kind}`);
    }
  }
  const total = (await one('select count(*)::int n from cases')).n;
  assert.ok(total > 20000, `a large matrix (${total})`);
});

// ---------------------------------------------------------------- the cases from the follow-up
// From here the data changes, only for the salon (not in the matrix above).
const text = async (kind, channel, user, booking, p_now) => {
  const nid = (await one(
    `insert into notifications (kind, channel, user_id, booking_id, business_id) values ($1, $2, $3, $4, $5) returning id`,
    [kind, channel, user, booking, F.SALON])).id;
  return (await db.query('select title, body, open from _notif_text($1, $2)', [nid, p_now])).rows[0];
};
const salonBooking = async (st, name, by = U.AR) => {
  day++;
  return mk({ biz: F.SALON, sec: F.SALON_SECTION, svcId: F.BRIDAL, staff: F.ARTIST, st, name, by });
};
const NOW = '2030-01-01T09:00:00Z';

test('an English customer, a business without an English name, cancelled_by_business: mark, isolated name, then the words', async () => {
  await db.query(`update businesses set name_ar = 'صالون النخبة', name_en = '' where id = $1`, [F.SALON]);
  await db.query(`update services set name_ar = 'مكياج', name_en = '' where id = $1`, [F.BRIDAL]);
  const b = await salonBooking('cancelled_by_business', 'Emma');
  const t = await text('cancelled_by_business', 'push', U.EN, b, NOW);
  assert.ok(t.body.startsWith(LRM + FSI + 'صالون النخبة' + PDI + ' cancelled your booking '), t.body);
  assert.ok(t.body.includes(' (' + FSI + 'مكياج' + PDI + '). Sorry about that.'), t.body);
  assert.equal(t.title, 'Booking cancelled');
  // the SMS: the same business name (Arabic, locked), the same rule; no service name in an SMS
  const s = await text('cancelled_by_business', 'sms', U.EN, b, NOW);
  assert.ok(s.body.startsWith(LRM + FSI + 'صالون النخبة' + PDI + ' cancelled your booking '), s.body);
  assert.ok(!s.body.includes('مكياج'));
});

test('an Arabic owner, new_booking for "John Smith": mark, then the isolated name and the colon', async () => {
  const b = await salonBooking('confirmed', 'John Smith');
  const t = await text('new_booking', 'push', U.AR_ADMIN, b, NOW);
  assert.ok(t.body.startsWith(RLM + FSI + 'John Smith' + PDI + ': مكياج'), t.body);
  assert.equal(t.title, 'حجز جديد');
  // an Arabic name for an Arabic owner stays as it was
  const b2 = await salonBooking('confirmed', 'سارة');
  assert.ok((await text('new_booking', 'push', U.AR_ADMIN, b2, NOW)).body.startsWith('سارة: مكياج'));
});

test('an English owner, cancelled_by_customer for an Arabic name and an Arabic-only service: both isolated, no mark', async () => {
  const b = await salonBooking('cancelled_by_customer', 'سارة');
  const t = await text('cancelled_by_customer', 'push', U.EN_ADMIN, b, NOW);
  assert.ok(t.body.startsWith('Booking cancelled: ' + FSI + 'سارة' + PDI + ', ' + FSI + 'مكياج' + PDI + ', '), t.body);
  // a Latin name for an English owner: nothing added to the name
  const b2 = await salonBooking('cancelled_by_customer', 'John Smith');
  assert.ok((await text('cancelled_by_customer', 'push', U.EN_ADMIN, b2, NOW)).body.startsWith('Booking cancelled: John Smith, ' + FSI + 'مكياج' + PDI));
});

test('an SMS follows the same rule, in both languages', async () => {
  const b = await salonBooking('confirmed', 'Emma', U.B4);
  // not needed: an Arabic customer, an Arabic business name
  const ar = await text('booking_confirmed', 'sms', U.AR, await salonBooking('confirmed', 'Ali'), NOW);
  assert.ok(ar.body.startsWith('تم تأكيد حجزك لدى صالون النخبة'), ar.body);
  // an English customer: the text starts in English, the Arabic business name is isolated, no mark first
  const en = await text('booking_confirmed', 'sms', U.EN, b, NOW);
  assert.ok(en.body.startsWith('Booking confirmed at ' + FSI + 'صالون النخبة' + PDI + ', '), en.body);
  // an Arabic customer, a business with only a Latin name: isolated; the text starts in Arabic
  await db.query(`update businesses set name_ar = 'Salon Elite' where id = $1`, [F.SALON]);
  const ar2 = await text('booking_confirmed', 'sms', U.AR, await salonBooking('confirmed', 'Ali'), NOW);
  assert.ok(ar2.body.startsWith('تم تأكيد حجزك لدى ' + FSI + 'Salon Elite' + PDI + '، '), ar2.body);
  // an Arabic customer's cancellation by a Latin-named business starts with the Latin name: mark
  const ar3 = await text('cancelled_by_business', 'sms', U.AR, await salonBooking('cancelled_by_business', 'Ali'), NOW);
  assert.ok(ar3.body.startsWith('أُلغي حجزك لدى ' + FSI + 'Salon Elite' + PDI), ar3.body);
});

test('a business whose text starts with the name: an Arabic admin sees a Latin name marked first', async () => {
  await db.query(`update businesses set name_ar = 'Salon Elite', name_en = '', status = 'pending' where id = $1`, [F.SALON]);
  const nid = (await one(
    `insert into notifications (kind, channel, user_id, business_id) values ('business_pending', 'push', $1, $2) returning id`, [U.AR_ADMIN, F.SALON])).id;
  const t = (await db.query('select title, body, open from _notif_text($1, $2)', [nid, NOW])).rows[0];
  assert.ok(t.body.startsWith('سُجّلت منشأة ' + FSI + 'Salon Elite' + PDI + ' وتنتظر قرارك.'), t.body);
  // an English admin and a Latin-first line: an Arabic name at the front gets the English mark
  await db.query(`update businesses set name_ar = 'صالون', name_en = '' where id = $1`, [F.SALON]);
  const nid2 = (await one(
    `insert into notifications (kind, channel, user_id, business_id) values ('business_pending', 'push', $1, $2) returning id`, [U.EN_ADMIN, F.SALON])).id;
  const t2 = (await db.query('select body from _notif_text($1, $2)', [nid2, NOW])).rows[0];
  assert.equal(t2.body, LRM + FSI + 'صالون' + PDI + ' registered and is waiting for your decision.');
  // an admin's reason that has letters of the other language is isolated too
  await db.query(`update businesses set status = 'rejected' where id = $1`, [F.SALON]);
  const nid3 = (await one(
    `insert into notifications (kind, channel, user_id, business_id, data) values ('business_rejected', 'push', $1, $2, '{"note": "ناقص"}') returning id`,
    [U.EN, F.SALON])).id;
  const t3 = (await db.query('select body from _notif_text($1, $2)', [nid3, NOW])).rows[0];
  assert.equal(t3.body, LRM + FSI + 'صالون' + PDI + ' was not approved. Reason: ' + FSI + 'ناقص' + PDI);
});

test('no notification, no row; and the helpers are not for clients', async () => {
  assert.equal((await db.query('select * from _notif_text($1, now())', [uid(999999)])).rows.length, 0);
  for (const f of ['_notif_words(uuid, timestamptz)', '_bidi_iso(text, boolean)', '_bidi_line(text, boolean)']) {
    const r = await one(`select has_function_privilege('anon', '${f}', 'execute') a, has_function_privilege('authenticated', '${f}', 'execute') u`);
    assert.deepEqual(r, { a: false, u: false }, f);
  }
});

test('the four functions pin search_path, as every function here does (0038)', async () => {
  const r = await db.query(`select proname, proconfig from pg_proc where proname in ('_notif_text', '_notif_words', '_bidi_iso', '_bidi_line') order by proname`);
  assert.equal(r.rows.length, 4);
  for (const row of r.rows) assert.deepEqual(row.proconfig, ['search_path=public'], row.proname);
});
