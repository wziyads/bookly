import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 40 (0062): _notif_text writes the booking texts once for venue and ordinary bookings. A pure refactor: every
// (title, body, open) it returns, and every case where it returns no row, must be byte-identical to 0061's. The old
// function is loaded here under another name and both are run over a large matrix of real rows.
const db = await makeDb();
const F = await seedFixture(db);
const old = readFileSync(new URL('../migrations/0061_owner_rules.sql', import.meta.url), 'utf8');
const start = old.indexOf('create or replace function _notif_text(');
assert.ok(start > 0);
const body = old.slice(start, old.indexOf('end $$;', start) + 'end $$;'.length);
await db.exec(body.replace('function _notif_text(', 'function _notif_text_0061('));

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { AR: uid(901), EN: uid(902), EN_ADMIN: uid(903), B1: uid(911), B2: uid(912), B3: uid(913), B4: uid(914), OWNER_P: uid(920) };
const users = [
  ['AR', 'Ali Customer', 'ar'], ['EN', 'Emma Customer', 'en'], ['EN_ADMIN', 'Admin En', 'en'],
  ['B1', 'Sara', 'ar'], ['B2', 'Sara 123 http://x.co now', 'ar'], ['B3', '1234 5678', 'ar'], ['B4', 'سارة محمد', 'ar'], ['OWNER_P', 'Pet Owner', 'en'],
];
for (const [k] of users) await db.query('insert into auth.users (id) values ($1)', [U[k]]);
for (const [k, name, loc] of users) await db.query('update profiles set full_name = $2, locale = $3 where id = $1', [U[k], name, loc]);
await db.query('update profiles set is_admin = true where id = $1', [U.EN_ADMIN]);
await db.query(`update businesses set name_en = 'Spa EN' where id = $1`, [F.SPA]);

// ---- services: Arabic-only, with an English name, a site visit
const svc = async (biz, sec, ar, en, kind = 'service') => (await one(
  `insert into services (business_id, section_id, name_ar, name_en, duration_min, price, kind) values ($1, $2, $3, $4, 30, $5, $6) returning id`,
  [biz, sec, ar, en, kind === 'service' ? 40 : 0, kind])).id;
const S = {
  HC: F.HAIRCUT, HC_EN: await svc(F.BARBER, F.BARBER_SECTION, 'قص شعر', 'Haircut EN'),
  SITE: await svc(F.BARBER, F.BARBER_SECTION, 'زيارة', 'Visit', 'site_visit'),
  MSG: await svc(F.SPA, F.SPA_M, 'تدليك', 'Massage EN'), MSG_AR: await svc(F.SPA, F.SPA_M, 'تدليك ٢', ''),
};
const STATUSES = ['pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_business'];
let day = 0;
const when = (h = 10) => new Date(Date.UTC(2030, 2, 1 + day, h - 3));
const mk = async ({ biz, sec, svcId, staff, st, name, by, group = null, hour = 10, dayOf = null }) => {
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
const names = ['Omar Q', 'عمر', 'A'];
let i = 0;
const bookers = [U.B1, U.B2, U.B3, U.B4];
for (const [b, s] of [['barber', 'HC'], ['barber', 'HC_EN'], ['barber', 'SITE'], ['spa', 'MSG'], ['spa', 'MSG_AR']]) {
  for (const st of STATUSES) {
    day++;
    await mk({ ...BIZ[b], svcId: S[s], st, name: names[i % 3], by: bookers[i % 4] });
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
const groups = [];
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
    ['cancelled_by_business', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed'],
  ]) groups.push(await group(b, sts, s));
}

// ---- venues: one with English names, one without
const venue = async (name_en, cr) => (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type, max_days_ahead)
   values ($1, 'venue', 'قاعة', $2, $3, $4, 'both', 'approved', 'hall', 36500) returning id`, [F.OWNER2, name_en, F.BURAYDAH, cr])).id;
const V1 = await venue('Hall EN', '1010000081');
const V2 = await venue('', '1010000082');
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
  [V2, VS.V2[0], 'سهرة قديمة', '']]) {
  for (const st of STATUSES) await vbooking(biz, ses, ar, en, st, names[j++ % 3], bookers[j % 4]);
}

// ---- reviews on a completed booking and a completed group member (review_request: no row once reviewed)
const done = (await db.query(`select id, group_id from bookings where status = 'completed' order by starts_at`)).rows;
await db.query(`insert into reviews (booking_id, business_id, author_id, rating) select id, business_id, $2, 5 from bookings where id = $1`, [done[0].id, U.B1]);
await db.query(`insert into reviews (booking_id, business_id, author_id, rating) select id, business_id, $2, 4 from bookings where id = $1`,
  [done.find(d => d.group_id).id, U.B1]);

// ---- extra businesses: every status, with and without an English name
const bizList = [];
for (const [st, en] of [['approved', 'Biz EN'], ['approved', ''], ['pending', 'Pend EN'], ['pending', ''], ['rejected', 'Rej EN'],
  ['rejected', ''], ['suspended', 'Susp EN'], ['suspended', '']]) {
  bizList.push((await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status)
     values ($1, 'barber', 'منشأة', $2, $3, '1010000090', 'men', $4) returning id`, [F.OWNER2, en, F.BURAYDAH, st])).id);
}
bizList.push(F.BARBER, F.SPA, F.PENDING_BIZ);

// ---- pets: records due on 2030-06-10, one replaced by a later one
const pet = async (owner, name) => (await one(`insert into pets (owner_id, name, species, size) values ($1, $2, 'cat', 'small') returning id`, [owner, name])).id;
const PET1 = await pet(U.OWNER_P, 'Milo'), PET2 = await pet(U.AR, 'ميمي');
const prec = async (petId, kind, name, due, given = '2026-01-01') => (await one(
  `insert into pet_records (pet_id, kind, name, given_on, next_due) values ($1, $2, $3, $4, $5) returning id`, [petId, kind, name, given, due])).id;
const PR = [];
for (const [p, k, n] of [[PET1, 'vaccine', 'Rabies'], [PET1, 'checkup', 'Annual'], [PET2, 'treatment', 'علاج'], [PET2, 'vaccine', 'تطعيم'], [PET2, 'checkup', 'فحص'], [PET1, 'treatment', 'Drops'], [PET2, 'treatment', 'Drops']]) {
  PR.push(await prec(p, k, n, '2030-06-10'));
}
PR.push(await prec(PET1, 'vaccine', 'Replaced', '2030-06-10'));
await prec(PET1, 'vaccine', 'Replaced', '2030-06-10', '2026-02-01');
PR.push(await prec(PET1, 'checkup', 'NoDue', null));

// ---- the notifications, from every kind
await db.exec('delete from notifications');
const INS = `insert into notifications (kind, channel, user_id, booking_id, venue_booking_id, business_id, pet_record_id, data) `;
const KINDS = `unnest(enum_range(null::notification_kind)) k(k)`;
const CH = `(values ('push'), ('sms')) c(c)`;
const RECIP = `(select id from profiles where id in ('${U.AR}', '${U.EN}', '${U.EN_ADMIN}')) r(r)`;
await db.query(INS + `select k, c, r, b.id, null, b.business_id, null, '{}' from bookings b, ${KINDS}, ${CH}, ${RECIP}`);
await db.query(INS + `select k, c, r, null, v.id, v.business_id, null, '{}' from venue_bookings v, ${KINDS}, ${CH}, ${RECIP}`);
// a booking reference without the business, and neither
await db.query(INS + `select k, c, r, b.id, null, null, null, '{}' from bookings b, ${KINDS}, ${CH}, ${RECIP} where b.person_name = 'Omar Q'`);
await db.query(INS + `select k, c, r, null, null, bz, null, d::jsonb from unnest($1::uuid[]) bz, ${KINDS}, ${CH}, ${RECIP},
  unnest(array['{}', '{"note": "Missing papers"}', '{"note": "سبب", "resubmitted": true}', '{"resubmitted": false}']) d`, [bizList]);
await db.query(INS + `select k, c, r, null, null, null, null, '{}' from ${KINDS}, ${CH}, ${RECIP}`);
await db.query(INS + `select k, c, null, null, null, null, null, '{}' from ${KINDS}, ${CH}`);
await db.query(INS + `select k, c, null, b.id, null, b.business_id, null, '{}' from bookings b, ${KINDS}, ${CH} where b.person_name = 'عمر'`);
// one row per record, kind, channel and due date (a unique index); the recipient rotates over owner, other users and none
let rot = 0;
for (const p of PR) for (const k of ['pet_due_7d', 'pet_due_today']) for (const c of ['push', 'sms']) for (const d of ['2030-06-10', '2030-06-11']) {
  const r = [U.OWNER_P, U.AR, null, U.EN, U.EN_ADMIN][rot++ % 5];
  await db.query(INS + `values ($1, $2, $3, null, null, null, $4, jsonb_build_object('due', $5::text))`, [k, c, r, p, d]);
}
await db.query(INS + `select 'daily_agenda', c, r, null, null, bz, null, jsonb_build_object('day', d, 'count', n)
  from unnest($1::uuid[]) bz, ${CH}, ${RECIP}, unnest(array['2030-06-10', '2030-06-11']) d, unnest(array[0, 1, 2, 3, 10, 11, 100, null]) n`, [bizList]);
await db.query(INS + `select 'daily_agenda', c, r, null, null, bz, null, '{}' from unnest($1::uuid[]) bz, ${CH}, ${RECIP}`, [bizList]);

// ---- the moments each notification is rendered at
await db.exec(`create table cases (nid uuid, p_now timestamptz)`);
const OFFS = `unnest(array[-9600, -960, -27, -25, -10, -2.5, -1, 1, 700, 800, 9600]) o(o)`;
await db.query(`insert into cases select n.id, b.starts_at - o.o * interval '1 hour' from notifications n join bookings b on b.id = n.booking_id, ${OFFS}`);
await db.query(`insert into cases select n.id, v.starts_at - o.o * interval '1 hour' from notifications n join venue_bookings v on v.id = n.venue_booking_id, ${OFFS}`);
await db.query(`insert into cases select n.id, t from notifications n, unnest(array['2030-06-10T12:00:00+03', '2030-06-03T12:00:00+03', '2030-06-04T12:00:00+03',
  '2030-06-10T23:30:00Z', '2030-06-11T00:30:00+03', '2030-06-12T12:00:00+03', '2029-06-10T12:00:00+03']::timestamptz[]) t
  where n.booking_id is null and n.venue_booking_id is null`);
await db.query(`insert into cases select n.id, t from notifications n join bookings b on b.id = n.booking_id,
  unnest(array['2030-06-10T12:00:00+03']::timestamptz[]) t where b.person_name = 'عمر' and n.booking_id is not null and n.business_id is null`);

test('0062 _notif_text returns exactly what 0061 did, for every kind, locale, channel and booking state', async () => {
  const diffs = (await db.query(
    `select n.kind::text, n.channel, c.p_now, o, w from cases c join notifications n on n.id = c.nid,
       lateral (select coalesce(jsonb_agg(to_jsonb(t)), '[]') o from _notif_text_0061(c.nid, c.p_now) t) a,
       lateral (select coalesce(jsonb_agg(to_jsonb(t)), '[]') w from _notif_text(c.nid, c.p_now) t) b
      -- Plan 58 (0070): the text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; take them out.
      where o::text is distinct from translate(w::text, chr(8206) || chr(8207) || chr(8296) || chr(8297), '') limit 5`)).rows;
  assert.deepEqual(diffs, [], 'a notification text differs from 0061');
});

test('the comparison covered every notification kind, with rows and with no row, and the cases that matter', async () => {
  const stats = (await db.query(
    `select n.kind::text kind, count(*)::int total, count(*) filter (where jsonb_array_length(o) > 0)::int rows,
            count(*) filter (where jsonb_array_length(o) = 0)::int empty
       from cases c join notifications n on n.id = c.nid,
       lateral (select coalesce(jsonb_agg(to_jsonb(t)), '[]') o from _notif_text_0061(c.nid, c.p_now) t) a
      group by 1`)).rows;
  const kinds = (await db.query(`select unnest(enum_range(null::notification_kind))::text k`)).rows.map(r => r.k);
  assert.ok(kinds.length >= 14);
  // Kinds added after 0062 (review_reported, 0067; business_reported, 0068; waiting_open, 0069) have no 0061 text to compare with;
  // 61-review-reports, 62-business-reports and 63-waiting cover them.
  for (const k of kinds.filter(k => !['review_reported', 'business_reported', 'waiting_open'].includes(k))) {
    const s = stats.find(r => r.kind === k);
    assert.ok(s && s.rows > 0 && s.empty > 0, `${k}: needs cases with a row and with no row (${JSON.stringify(s)})`);
  }
  // each source and shape produced text, in both locales and both channels
  const texts = (await db.query(
    `select n.channel, p.locale, n.kind::text kind, (n.venue_booking_id is not null) venue, t.body, t.open
       from cases c join notifications n on n.id = c.nid join profiles p on p.id = n.user_id,
       lateral _notif_text_0061(c.nid, c.p_now) t`)).rows;
  const has = (f) => texts.some(f);
  for (const loc of ['ar', 'en']) for (const ch of ['push', 'sms']) for (const venue of [false, true]) {
    for (const kind of ['booking_confirmed', 'reminder_24h', 'cancelled_by_business', 'new_booking', 'cancelled_by_customer']) {
      assert.ok(has(t => t.locale === loc && t.channel === ch && t.venue === venue && t.kind === kind), `${loc} ${ch} ${venue} ${kind}`);
    }
  }
  assert.ok(has(t => /group of 3/.test(t.body)) && has(t => /^مجموعة|مجموعة، /.test(t.body) || /مجموعة/.test(t.body)), 'group wording');
  assert.ok(has(t => /part of your booking/.test(t.body)) && has(t => /أُلغي جزء من حجزك/.test(t.body)), 'partial cancel');
  assert.ok(has(t => /Site visit/.test(t.body)) && has(t => /زيارة معاينة/.test(t.body)), 'site visit');
  assert.ok(has(t => /Spa EN/.test(t.body)) && has(t => t.channel === 'sms' && /Spa|تدليك|منشأة|Barber/.test(t.body)), 'business names');
  assert.ok(has(t => t.kind === 'reminder_2h') && has(t => t.venue && t.kind === 'reminder_2h') === false, 'a venue has no 2h reminder');
  assert.ok(has(t => t.open.startsWith('/venue-booking/')) && has(t => t.open.startsWith('/biz/venue-booking/'))
    && has(t => t.open.startsWith('/biz/booking/')) && has(t => t.open.startsWith('/booking/')), 'links');
  const total = (await one('select count(*)::int n from cases')).n;
  assert.ok(total > 20000, `a large matrix (${total})`);
});
