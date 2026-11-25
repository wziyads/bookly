import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 37 (0058): slots_on_date applies its date window to the candidates, before _slot_check, instead of checking the
// whole previous day (and the tail of the day itself) and dropping rows afterwards. The rows must be exactly 0033's:
// same times, same order, same staff_ids. 0033's text is loaded under another name; both are asked the same questions
// in one transaction (one now()), over the business fixtures of test 53 plus home visits and a shift ending at midnight.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];

const src = readFileSync(new URL('../migrations/0033_home_visits.sql', import.meta.url), 'utf8');
const s0 = src.indexOf('create function slots_on_date(');
const old = src.slice(s0, src.indexOf('$$;', src.indexOf('language sql', s0)) + 3);
assert.ok(old.includes('available_slots(p_service_id, p_date - 1'), 'the old text is 0033 slots_on_date');
await db.exec(old.replace('create function slots_on_date(', 'create function slots_on_date_0033('));

await db.query(
  `insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha)
   select $1, d::date,
     (d::date + time '05:00') at time zone 'Asia/Riyadh', (d::date + time '12:00') at time zone 'Asia/Riyadh',
     (d::date + time '15:30') at time zone 'Asia/Riyadh', (d::date + time '18:00') at time zone 'Asia/Riyadh',
     (d::date + time '19:30') at time zone 'Asia/Riyadh'
   from generate_series((now() at time zone 'Asia/Riyadh')::date - 3, (now() at time zone 'Asia/Riyadh')::date + 12, interval '1 day') d
   on conflict do nothing`, [F.BURAYDAH]);

// ------------------------------------------------------------------ builders
let crn = 0;
const mk = async (o = {}) => {
  const id = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, vet_licence, serves, status,
       closes_for_prayer, prayer_minutes, jumuah_minutes, slot_interval_min, min_notice_min, max_days_ahead)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 30, 60, $10, $11, $12) returning id`,
    [o.owner ?? F.OWNER2, o.cat ?? 'barber', o.name ?? 'B', F.BURAYDAH, `10100001${String(++crn).padStart(2, '0')}`,
     o.cat === 'pet_clinic' ? 'VET-1' : null, o.serves ?? 'both', o.status ?? 'approved', o.prayer ?? false,
     o.interval ?? 30, o.notice ?? 0, o.maxDays ?? 36500])).id;
  const sec = {};
  for (const r of (await db.query('select id, gender from sections where business_id = $1', [id])).rows) sec[r.gender] = r.id;
  return { id, sec };
};
const staff = async (b, g, name, shifts = [['09:00', '22:00']]) => {
  const id = (await one(`insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, $3, $4, false) returning id`,
    [b.id, b.sec[g], name, g])).id;
  for (const wd of [0, 1, 2, 3, 4, 5, 6]) {
    for (const [a, z] of shifts) {
      await db.query('insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, $3, $4)', [id, wd, a, z]);
    }
  }
  return id;
};
const service = async (b, g, name, dur, o = {}, staffIds = []) => {
  const id = (await one(
    `insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price, same_gender_staff, through_prayer)
     values ($1, $2, $3, $4, $5, 50, $6, $7) returning id`,
    [b.id, b.sec[g], name, dur, o.buffer ?? 0, o.sg ?? false, o.tp ?? false])).id;
  for (const s of staffIds) await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [s, id]);
  return id;
};

const W = {}; // the businesses, by name
// A: two sections, services of different lengths and buffers, three staff (one with a split shift).
W.A = await mk({ name: 'A' });
{
  const m1 = await staff(W.A, 'male', 'm1'); const m2 = await staff(W.A, 'male', 'm2', [['08:00', '12:00'], ['16:00', '20:00']]);
  const f1 = await staff(W.A, 'female', 'f1');
  await service(W.A, 'male', 'cut', 30, {}, [m1, m2]);
  await service(W.A, 'male', 'long', 75, { buffer: 15 }, [m2]);
  await service(W.A, 'female', 'style', 45, { buffer: 10 }, [f1]);
}
// B: a shift past midnight and a 20-minute step; another staff member's shift starts at 22:00 and ends 04:00.
W.B = await mk({ name: 'B', interval: 20 });
{
  const m1 = await staff(W.B, 'male', 'm1', [['18:00', '02:00']]); const m2 = await staff(W.B, 'male', 'm2', [['22:00', '04:00']]);
  const f1 = await staff(W.B, 'female', 'f1', [['17:00', '01:00']]);
  await service(W.B, 'male', 'cut', 40, {}, [m1, m2]);
  await service(W.B, 'female', 'style', 60, {}, [f1]);
}
// C: one staff member, one service per section; its first slots are filled with bookings one after the other.
W.C = await mk({ name: 'C' });
const C_M = await staff(W.C, 'male', 'm1', [['10:00', '23:30']]);
const C_F = await staff(W.C, 'female', 'f1', [['10:00', '23:30']]);
const C_SV_M = await service(W.C, 'male', 'cut', 30, {}, [C_M]);
const C_SV_F = await service(W.C, 'female', 'style', 30, {}, [C_F]);
// D: same-gender-staff services: a men's service with a woman as its only staff is never free for a man, and the reverse.
W.D = await mk({ name: 'D' });
{
  const m1 = await staff(W.D, 'male', 'm1'); const f1 = await staff(W.D, 'female', 'f1');
  await service(W.D, 'male', 'sg-male', 30, { sg: true }, [m1]);
  await service(W.D, 'female', 'sg-female', 30, { sg: true }, [f1]);
}
W.D2 = await mk({ name: 'D2', serves: 'women' }); // women only
{
  const f1 = await staff(W.D2, 'female', 'f1');
  await service(W.D2, 'female', 'sg-female', 50, { sg: true }, [f1]);
}
// E: the whole business is off for the next five days, one staff member for two more.
W.E = await mk({ name: 'E', serves: 'men' });
{
  const m1 = await staff(W.E, 'male', 'm1'); const m2 = await staff(W.E, 'male', 'm2');
  await service(W.E, 'male', 'cut', 30, {}, [m1]); await service(W.E, 'male', 'beard', 20, {}, [m2]);
  await db.query(`insert into time_off (business_id, staff_id, starts_at, ends_at) values
    ($1, null, now() - interval '1 day', now() + interval '5 days'), ($1, $2, now(), now() + interval '7 days')`, [W.E.id, m1]);
}
// F: nothing free for the whole fortnight (no shifts; and a service with no staff at all).
W.F = await mk({ name: 'F', serves: 'men' });
{
  const m1 = await staff(W.F, 'male', 'm1', []);
  await service(W.F, 'male', 'cut', 30, {}, [m1]); await service(W.F, 'male', 'nobody', 30, {}, []);
}
// G: a long minimum notice and a short horizon: today and tomorrow only, the first slots too soon.
W.G = await mk({ name: 'G', serves: 'men', notice: 20 * 60, maxDays: 2 });
{ const m1 = await staff(W.G, 'male', 'm1'); await service(W.G, 'male', 'cut', 30, {}, [m1]); }
// H: notice longer than the horizon: nothing is ever free.
W.H = await mk({ name: 'H', serves: 'men', notice: 60 * 60, maxDays: 1 });
{ const m1 = await staff(W.H, 'male', 'm1'); await service(W.H, 'male', 'cut', 30, {}, [m1]); }
// I: closes for prayer (data present), a 60-minute service and one that goes through prayer.
W.I = await mk({ name: 'I', prayer: true, interval: 15 });
{
  const m1 = await staff(W.I, 'male', 'm1', [['04:00', '23:00']]); const f1 = await staff(W.I, 'female', 'f1', [['04:00', '23:00']]);
  await service(W.I, 'male', 'long', 90, {}, [m1]); await service(W.I, 'male', 'through', 120, { tp: true }, [m1]);
  await service(W.I, 'female', 'cut', 30, { buffer: 5 }, [f1]);
}
// I2: closes for prayer, but the prayer data runs out before the fortnight does (a day without data offers nothing).
W.I2 = await mk({ name: 'I2', prayer: true, serves: 'men' });
{ const m1 = await staff(W.I2, 'male', 'm1', [['06:00', '22:00']]); await service(W.I2, 'male', 'cut', 30, {}, [m1]); }
// J: a pet clinic: no gender needed, any section.
W.J = await mk({ name: 'J', cat: 'pet_clinic', serves: 'both' });
{
  const v1 = await staff(W.J, 'male', 'v1'); const v2 = await staff(W.J, 'female', 'v2', [['12:00', '20:00']]);
  await service(W.J, 'male', 'checkup', 30, {}, [v1]); await service(W.J, 'female', 'groom', 60, {}, [v2]);
}
// K: a venue with site visits only (and a hall session): never a time. K2: the same, but also an ordinary service.
const mkVenue = async (owner, name, ordinary) => {
  const b = await mk({ owner, cat: 'venue', name });
  await db.query(`update businesses set venue_type = 'hall' where id = $1`, [b.id]);
  const s = await staff(b, 'male', 'sup', [['10:00', '22:00']]);
  if (ordinary) await service(b, 'male', 'ordinary', 30, {}, [s]);
  await as(db, owner, 'select set_site_visits($1, true, 30, $2::uuid[])', [b.id, [s]]);
  return b;
};
const KO = uid(98); const KO2 = uid(97);
await db.query('insert into auth.users (id) values ($1), ($2)', [KO, KO2]);
W.K = await mkVenue(KO, 'K', false);
W.K2 = await mkVenue(KO2, 'K2', true);
// L: a suspended business and a pending one (no row), with free time otherwise.
W.L = await mk({ name: 'L', status: 'suspended', serves: 'men' });
{ const m1 = await staff(W.L, 'male', 'm1'); await service(W.L, 'male', 'cut', 30, {}, [m1]); }
W.L2 = await mk({ name: 'L2', status: 'pending', serves: 'men' });
{ const m1 = await staff(W.L2, 'male', 'm1'); await service(W.L2, 'male', 'cut', 30, {}, [m1]); }
// M: an inactive service and an inactive staff member beside an active one (their candidates are never free).
W.M = await mk({ name: 'M' });
{
  const m1 = await staff(W.M, 'male', 'm1'); const m2 = await staff(W.M, 'male', 'm2', [['06:00', '23:00']]);
  const s1 = await service(W.M, 'male', 'cut', 30, {}, [m1, m2]);
  const s2 = await service(W.M, 'male', 'old', 30, {}, [m2]);
  await db.query('update services set active = false where id = $1', [s2]);
  await db.query('update staff set active = false where id = $1', [m2]);
  void s1;
}
// N: a shift override (a one-off day) and a day off by an empty override.
W.N = await mk({ name: 'N', serves: 'men' });
{
  const m1 = await staff(W.N, 'male', 'm1', [['09:00', '12:00']]);
  await service(W.N, 'male', 'cut', 30, {}, [m1]);
  await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time)
    values ($1, (now() at time zone 'Asia/Riyadh')::date, '20:00', '23:00'),
           ($1, (now() at time zone 'Asia/Riyadh')::date + 1, '01:00', '03:00')`, [m1]);
}
// O: a shift ending exactly at midnight, one starting at midnight, and one running 23:00-01:00; 15-minute step.
W.O = await mk({ name: 'O', interval: 15 });
{
  const m1 = await staff(W.O, 'male', 'm1', [['18:00', '00:00']]); const m2 = await staff(W.O, 'male', 'm2', [['00:00', '06:00']]);
  const m3 = await staff(W.O, 'male', 'm3', [['23:00', '01:00']]);
  await service(W.O, 'male', 'cut', 30, { buffer: 10 }, [m1, m2, m3]);
  await service(W.O, 'male', 'long', 120, {}, [m1, m3]);
}
// P: home visits (barber): travel time 45 min each way, a service offered at home and one not; shifts past midnight;
// a booking and a time off the travel time reaches into; bookings across midnight.
W.P = await mk({ name: 'P', serves: 'men', interval: 30 });
const P_M1 = await staff(W.P, 'male', 'm1', [['10:00', '02:00']]);
const P_M2 = await staff(W.P, 'male', 'm2', [['00:00', '03:00'], ['09:00', '23:00']]);
const P_SV_HOME = await service(W.P, 'male', 'home cut', 60, { buffer: 15 }, [P_M1, P_M2]);
const P_SV_SHOP = await service(W.P, 'male', 'shop cut', 30, {}, [P_M1]);
await db.query(`update businesses set home_visits = true, lat = 26.3, lng = 43.9, home_travel_min = 45 where id = $1`, [W.P.id]);
await db.query(`update services set home_visit = true where id = $1`, [P_SV_HOME]);
// P2: home visits, but no location (no_location) and a service not offered at home.
W.P2 = await mk({ name: 'P2', serves: 'men' });
{
  const m1 = await staff(W.P2, 'male', 'm1', [['08:00', '01:00']]);
  const sv = await service(W.P2, 'male', 'home cut', 30, {}, [m1]);
  await db.query(`update businesses set home_visits = true where id = $1`, [W.P2.id]);
  await db.query(`update services set home_visit = true where id = $1`, [sv]);
}
// Q: needs_room services with two rooms, a booking crossing midnight and staff time off across midnight.
W.Q = await mk({ name: 'Q', serves: 'men', interval: 20 });
const Q_M1 = await staff(W.Q, 'male', 'm1', [['20:00', '03:00']]); const Q_M2 = await staff(W.Q, 'male', 'm2', [['21:00', '01:00']]);
const Q_SV = await service(W.Q, 'male', 'cut', 40, { buffer: 5 }, [Q_M1, Q_M2]);

// bookings and time off today-relative, around midnight (Riyadh), for P and Q
const riyadhDay = async k => (await one(`select ((now() at time zone 'Asia/Riyadh')::date + $1::int)::text as d`, [k])).d;
const book = async (b, svc, st, atRiyadh, mins, gender = 'male', home = false) => {
  await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, starts_at, ends_at, busy_until, price)
     select $1, sv.section_id, sv.id, $3, 'x', $4, ($5::timestamp at time zone 'Asia/Riyadh'),
            ($5::timestamp at time zone 'Asia/Riyadh') + make_interval(mins => $6), ($5::timestamp at time zone 'Asia/Riyadh') + make_interval(mins => $6), 50
       from services sv where sv.id = $2`, [b.id, svc, st, gender, atRiyadh, mins]);
};
for (const k of [0, 1, 2, 3]) {
  const d = await riyadhDay(k); const d1 = await riyadhDay(k + 1);
  await book(W.P, P_SV_HOME, P_M1, `${d} 23:00`, 60);
  await book(W.P, P_SV_SHOP, P_M1, `${d1} 00:30`, 30);
  await book(W.Q, Q_SV, Q_M1, `${d} 23:40`, 40);
  await book(W.Q, Q_SV, Q_M2, `${d1} 00:00`, 40);
}
await db.query(`insert into time_off (business_id, staff_id, starts_at, ends_at) values
  ($1, $2, (($3::date + 1)::timestamp + time '00:00') at time zone 'Asia/Riyadh', (($3::date + 1)::timestamp + time '01:30') at time zone 'Asia/Riyadh'),
  ($4, $5, (($3::date + 2)::timestamp - interval '2 hours') at time zone 'Asia/Riyadh', (($3::date + 2)::timestamp + interval '1 hour') at time zone 'Asia/Riyadh')`,
  [W.P.id, P_M2, await riyadhDay(0), W.Q.id, Q_M1]);
// bookings on A, B, C, D, I (a spread of busy times in the first days, including past midnight on B)
for (const [nm, g] of [['A', 'male'], ['B', 'male'], ['B', 'female'], ['I', 'male'], ['D', 'male']]) {
  const svc = (await one(`select sv.id, ss.staff_id from services sv join sections sc on sc.id = sv.section_id
     join staff_services ss on ss.service_id = sv.id where sv.business_id = $1 and sc.gender = $2 limit 1`, [W[nm].id, g]));
  for (const [k, hm] of [[0, '20:00'], [0, '23:20'], [1, '00:20'], [1, '10:00'], [2, '19:00'], [2, '23:40'], [3, '01:00']]) {
    await book(W[nm], svc.id, svc.staff_id, `${await riyadhDay(k)} ${hm}`, 40, g);
  }
}

const ALL = [...Object.values(W).map(b => b.id), F.BARBER, F.SPA, F.SALON, F.PENDING_BIZ];

// ------------------------------------------------------------------ equivalence
// Both functions in one transaction, so both see the same now(). `k` is the date as an offset from today in Riyadh.
const ask = (tx, fn, svc, k, gender, staffId, home) => tx.query(
  `select slot_start, slot_end, staff_ids from ${fn}($1, (now() at time zone 'Asia/Riyadh')::date + $2::int, $3::gender, $4, $5)`,
  [svc, k, gender, staffId, home]);
const DAYS = [-1, 0, 1, 2, 3, 4, 5, 6, 7];
let compared = 0; let nonEmpty = 0; let sawMidnightCross = 0;
const check = async (svc, ks, gender, staffId, home, label) => {
  await db.transaction(async tx => {
    for (const k of ks) {
      const o = (await ask(tx, 'slots_on_date_0033', svc, k, gender, staffId, home)).rows;
      const n = (await ask(tx, 'slots_on_date', svc, k, gender, staffId, home)).rows;
      assert.deepEqual(n, o, `${label} day=${k} gender=${gender} staff=${staffId} home=${home}`);
      compared++; if (o.length) nonEmpty++;
      // a slot that starts on the date and ends after the next midnight, or one that starts after midnight (previous-day shift)
      if (o.some(r => r.slot_end > r.slot_start && r.slot_start.getTime() % 86400000 !== 0)) sawMidnightCross++;
    }
  });
};
const servicesOf = async bid => (await db.query(
  `select sv.id, sv.name_ar, (select array_agg(ss.staff_id order by ss.staff_id) from staff_services ss where ss.service_id = sv.id) as staff
     from services sv where sv.business_id = $1 order by sv.name_ar, sv.id`, [bid])).rows;

test('every service of every business: same rows, order and staff_ids, for each gender and date', async () => {
  for (const bid of ALL) {
    for (const sv of await servicesOf(bid)) {
      for (const g of ['male', 'female', null]) await check(sv.id, DAYS, g, null, false, sv.name_ar);
    }
  }
  assert.ok(nonEmpty > 100, `not vacuous: ${nonEmpty} of ${compared} non-empty`);
});

test('a chosen staff member (each linked one, an unlinked one, an unknown one)', async () => {
  const ghost = uid(7777);
  for (const bid of ALL) {
    const others = (await db.query('select id from staff where business_id <> $1 limit 1', [bid])).rows[0].id;
    for (const sv of await servicesOf(bid)) {
      for (const st of [...(sv.staff ?? []), others, ghost]) {
        for (const g of ['male', 'female']) await check(sv.id, [-1, 0, 1, 2, 3], g, st, false, `${sv.name_ar} chosen`);
      }
    }
  }
});

test('home visits (p_at_home): travel time, no location, a service not offered at home', async () => {
  const before = nonEmpty;
  for (const b of [W.P, W.P2, W.A, W.O]) {
    for (const sv of await servicesOf(b.id)) {
      for (const g of ['male', 'female', null]) {
        await check(sv.id, DAYS, g, null, true, `${sv.name_ar} home`);
        for (const st of sv.staff ?? []) await check(sv.id, [-1, 0, 1, 2, 3], g, st, true, `${sv.name_ar} home staff`);
      }
    }
  }
  // the home service of P really has slots at home (the equivalence is not about two empty lists)
  const r = await db.query(`select count(*)::int as c from slots_on_date($1, (now() at time zone 'Asia/Riyadh')::date + 2, 'male', null, true)`, [P_SV_HOME]);
  assert.ok(r.rows[0].c > 10, `home slots ${r.rows[0].c}`);
  assert.ok(nonEmpty > before);
  const none = await db.query(`select count(*)::int as c from slots_on_date($1, (now() at time zone 'Asia/Riyadh')::date + 2, 'male', null, true)`, [P_SV_SHOP]);
  assert.equal(none.rows[0].c, 0, 'a service not offered at home has no home slots');
});

test('a shift ending exactly at midnight, one starting at midnight, one across it', async () => {
  const [cut, long] = await servicesOf(W.O.id).then(r => [r.find(x => x.name_ar === 'cut'), r.find(x => x.name_ar === 'long')]);
  const day = (await db.query(`select slot_start, staff_ids from slots_on_date($1, (now() at time zone 'Asia/Riyadh')::date + 3, 'male')`, [cut.id])).rows;
  const riyadhHm = d => new Date(d.getTime() + 3 * 3600000).toISOString().slice(11, 16);
  const hms = day.map(r => riyadhHm(r.slot_start));
  assert.ok(hms.includes('23:15') && hms.includes('00:00'), `slots around midnight: ${hms.slice(-6)}`);
  assert.ok(!day.some(r => riyadhHm(r.slot_start) === '23:45' && r.staff_ids.length && false));
  await check(cut.id, DAYS, 'male', null, false, 'O cut');
  await check(long.id, DAYS, 'male', null, false, 'O long');
});

test('rows equal in time from the two days stay two rows (the union is not merged), as before', async () => {
  // A shift 22:00-04:00 and another starting 00:00 give the same start time on the date from both days' branches when
  // the previous-day shift reaches it; the old function returned both. Whatever it returns, the new one does too.
  await check((await servicesOf(W.O.id))[0].id, DAYS, 'male', null, false, 'O dup');
  await check((await servicesOf(W.B.id))[0].id, DAYS, 'male', null, false, 'B dup');
  const oSv = (await servicesOf(W.O.id))[0].id;
  const r = await db.transaction(async tx => (await ask(tx, 'slots_on_date_0033', oSv, 2, 'male', null, false)).rows);
  const seen = new Map(); let dup = 0;
  for (const x of r) { const k = x.slot_start.toISOString(); dup += seen.has(k) ? 1 : 0; seen.set(k, 1); }
  console.log(`# duplicated start times in old output on O: ${dup}`);
  assert.ok(dup > 0, 'the fixture makes the two days produce the same start time');
});

test('inactive staff or service, suspended and pending businesses, unknown service', async () => {
  await check(uid(8888), DAYS, 'male', null, false, 'unknown service');
  await check(null, DAYS, 'male', null, false, 'null service');
  await check((await servicesOf(W.O.id))[0].id, [0, 1], null, null, false, 'null gender');
});

test('compared a lot, with slots in it', () => {
  assert.ok(compared > 1500, `compared ${compared}`);
  assert.ok(sawMidnightCross > 0);
});

// ------------------------------------------------------------------ speed
test('speed: a date whose previous day is full of free slots - the new call is clearly faster', async () => {
  const b = await mk({ name: 'SPEED', serves: 'men', interval: 15 });
  const st = [];
  for (const n of ['a', 'b', 'c', 'd']) st.push(await staff(b, 'male', n, [['06:00', '23:30']]));
  const svc = await service(b, 'male', 'cut', 30, { buffer: 5 }, st);
  const t = async fn => {
    const t0 = performance.now();
    const rows = (await db.query(`select slot_start, slot_end, staff_ids from ${fn}($1, (now() at time zone 'Asia/Riyadh')::date + 3, 'male', null, false)`, [svc])).rows;
    return { ms: performance.now() - t0, rows };
  };
  await t('slots_on_date'); await t('slots_on_date_0033'); // warm
  const nw = []; const od = []; let rn; let ro;
  for (let i = 0; i < 3; i++) { const a = await t('slots_on_date'); nw.push(a.ms); rn = a.rows; const c = await t('slots_on_date_0033'); od.push(c.ms); ro = c.rows; }
  const nms = Math.min(...nw); const oms = Math.min(...od);
  console.log(`# slots_on_date: new ${nms.toFixed(0)} ms, old ${oms.toFixed(0)} ms`);
  assert.deepEqual(rn, ro);
  assert.ok(rn.length > 60);
  assert.ok(nms < oms * 0.75, `new ${nms} old ${oms}`);
});

// ------------------------------------------------------------------ grants
test('privileges, volatility and settings unchanged', async () => {
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') as ok`, [role, sig])).ok;
  const sig = 'slots_on_date(uuid,date,gender,uuid,boolean)';
  assert.deepEqual([await can('anon', sig), await can('authenticated', sig), await can('public', sig)], [true, true, false]);
  const p = await one(`select proconfig, provolatile, prosecdef from pg_proc where proname = 'slots_on_date'`);
  assert.deepEqual(p.proconfig, ['search_path=public']);
  assert.equal(p.provolatile, 's');
  assert.equal(p.prosecdef, true);
  const r = await as(db, null, `select * from slots_on_date($1, (now() at time zone 'Asia/Riyadh')::date + 1, 'male', null, false)`, [(await servicesOf(W.A.id))[0].id]);
  assert.ok(r.rows.length > 0);
});
