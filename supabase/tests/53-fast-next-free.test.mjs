import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 36 (0057): next_free_slots stops at the first free slot (_first_free_slot) instead of building every slot of every
// service. The card's earliest time must be exactly what 0043's function returned, so 0043's text is loaded under another
// name and both are asked the same questions, in one transaction (one now()), on many different businesses.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];

const src = readFileSync(new URL('../migrations/0043_site_visits.sql', import.meta.url), 'utf8');
const start = src.indexOf('create or replace function next_free_slots(');
const old = src.slice(start, src.indexOf('end $$;', start) + 'end $$;'.length);
assert.ok(old.includes('slots_on_date(sv.id'), 'the old text is 0043 next_free_slots');
await db.exec(old.replace('create or replace function next_free_slots(', 'create function next_free_slots_0043('));

// Prayer times for the coming weeks (the fixture has 2030 only), so a prayer-closing business can have slots today.
await db.query(
  `insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha)
   select $1, d::date,
     (d::date + time '05:00') at time zone 'Asia/Riyadh', (d::date + time '12:00') at time zone 'Asia/Riyadh',
     (d::date + time '15:30') at time zone 'Asia/Riyadh', (d::date + time '18:00') at time zone 'Asia/Riyadh',
     (d::date + time '19:30') at time zone 'Asia/Riyadh'
   from generate_series((now() at time zone 'Asia/Riyadh')::date - 1, (now() at time zone 'Asia/Riyadh')::date + 20, interval '1 day') d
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

const ALL = [...Object.values(W).map(b => b.id), F.BARBER, F.SPA, F.SALON, F.PENDING_BIZ];

// ------------------------------------------------------------------ equivalence
// Both functions in one transaction, so both see the same now().
const both = (ids, gender, days) => db.transaction(async tx => {
  const args = days === undefined ? [ids, gender] : [ids, gender, days];
  const q = fn => tx.query(`select business_id, slot_start from ${fn}($1::uuid[], $2::gender${days === undefined ? '' : ', $3'})`, args);
  return { o: (await q('next_free_slots_0043')).rows, n: (await q('next_free_slots')).rows };
});
const same = async (ids, gender, days, label) => {
  const { o, n } = await both(ids, gender, days);
  assert.deepEqual(n, o, `${label} gender=${gender} days=${days}`);
  return o;
};

test('the earliest time equals 0043\'s for every business, gender and horizon', async () => {
  const found = {};
  for (const gender of ['male', 'female', null]) {
    for (const days of [undefined, 0, 1, 2, 3, 7, 14, 99, null]) {
      const rows = await same(ALL, gender, days, 'all');
      if (days === 14 || days === undefined) for (const r of rows) (found[r.business_id] ??= new Set()).add(gender);
    }
    for (const [name, b] of Object.entries(W)) await same([b.id], gender, 14, name);
  }
  // the fixture businesses and odd id lists: unknown ids, duplicates, null, empty, order
  const ghost = uid(5555);
  for (const gender of ['male', 'female', null]) {
    await same([ghost, W.A.id, ghost, W.A.id], gender, 7, 'dups');
    await same([...ALL].reverse(), gender, 14, 'reversed');
    await same([], gender, 7, 'empty');
    await same(null, gender, 7, 'null ids');
  }
  // the equivalence is not vacuous: most businesses have a time, and the special ones have none
  const rows = (await both(ALL, 'male', 14)).o;
  const has = id => rows.some(r => r.business_id === id);
  for (const n of ['A', 'B', 'C', 'D', 'E', 'G', 'I', 'J', 'K2', 'M', 'N']) assert.ok(has(W[n].id), `${n} has a time for a man`);
  for (const n of ['F', 'H', 'K', 'L', 'L2']) assert.ok(!has(W[n].id), `${n} has none`);
  assert.ok(!has(F.PENDING_BIZ));
  // a woman: D's female service is staffed by a woman, D2 women only; a man sees no D2
  const fem = (await both(ALL, 'female', 14)).o;
  assert.ok(fem.some(r => r.business_id === W.D2.id) && !rows.some(r => r.business_id === W.D2.id));
  // no gender: only the pet clinic
  assert.deepEqual((await both(ALL, null, 14)).n.map(r => r.business_id), [W.J.id]);
});

test('the day on which the first time falls differs across the fixtures (several days are covered)', async () => {
  const rows = (await both(ALL, 'male', 14)).n;
  const days = new Set(rows.map(r => r.slot_start.toISOString().slice(0, 10)));
  assert.ok(days.size >= 2, [...days].join());
});

test('bookings filling the first slots, one after the other: the time keeps matching', async () => {
  const fill = async (svc, st, gender) => {
    const row = (await both([W.C.id], gender, 14)).o[0];
    assert.ok(row, 'a time to fill');
    const s = row.slot_start;
    await db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, starts_at, ends_at, busy_until, price)
       select $1, sv.section_id, sv.id, $3, 'x', $4, $5::timestamptz, $5::timestamptz + interval '30 minutes',
              $5::timestamptz + interval '30 minutes', 50 from services sv where sv.id = $2`, [W.C.id, svc, st, gender, s]);
    return s;
  };
  let prev = null;
  for (let i = 0; i < 12; i++) {
    const s = await fill(C_SV_M, C_M, 'male');
    if (prev) assert.ok(s > prev, 'the earliest time moves later as it fills');
    prev = s;
  }
  prev = null;
  for (let i = 0; i < 12; i++) {
    const s = await fill(C_SV_F, C_F, 'female');
    if (prev) assert.ok(s > prev);
    prev = s;
  }
  // cancelled bookings free their slots again: still the same answer
  await db.query(`update bookings set status = 'cancelled_by_customer' where business_id = $1 and starts_at in
    (select min(starts_at) from bookings where business_id = $1 group by staff_id)`, [W.C.id]);
  for (const g of ['male', 'female', null]) await same([W.C.id], g, 14, 'C after cancel');
  // fill the whole of C for the day: only later days are free
  await db.query(`insert into time_off (business_id, starts_at, ends_at) values ($1, now() - interval '1 hour', now() + interval '3 days')`, [W.C.id]);
  for (const g of ['male', 'female']) await same([W.C.id], g, 14, 'C off');
  for (const g of ['male', 'female', null]) await same(ALL, g, 14, 'all after fill');
});

// ------------------------------------------------------------------ speed
test('speed: 10 businesses x 8 services x 3 staff - the new call is much faster and gives the same answer', async () => {
  const ids = [];
  for (let i = 0; i < 10; i++) {
    const b = await mk({ name: `S${i}`, serves: 'men' });
    const st = [await staff(b, 'male', 'a'), await staff(b, 'male', 'b'), await staff(b, 'male', 'c')];
    for (let k = 0; k < 8; k++) await service(b, 'male', `sv${k}`, 30 + 15 * (k % 4), { buffer: k % 3 * 5 }, st);
    ids.push(b.id);
  }
  const t = async fn => {
    const t0 = performance.now();
    const rows = (await db.query(`select business_id, slot_start from ${fn}($1::uuid[], 'male', 7)`, [ids])).rows;
    return { ms: performance.now() - t0, rows };
  };
  const nw = await t('next_free_slots');
  const od = await t('next_free_slots_0043');
  console.log(`# next_free_slots: new ${nw.ms.toFixed(0)} ms, old ${od.ms.toFixed(0)} ms`);
  assert.equal(od.rows.length, 10);
  // the two calls are a moment apart; the first slot of each business is the same unless the clock crossed a slot
  assert.deepEqual(nw.rows.map(r => r.business_id), od.rows.map(r => r.business_id));
  assert.ok(nw.ms < od.ms / 3 || nw.ms < 1000, `new ${nw.ms} old ${od.ms}`);
});

// ------------------------------------------------------------------ grants
test('privileges: _first_free_slot is internal; next_free_slots keeps its grants and settings', async () => {
  const can = async (role, sig) => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') as ok`, [role, sig])).ok;
  for (const role of ['anon', 'authenticated', 'public']) {
    assert.equal(await can(role, '_first_free_slot(uuid,date,gender)'), false, role);
  }
  assert.deepEqual([await can('anon', 'next_free_slots(uuid[],gender,int)'), await can('authenticated', 'next_free_slots(uuid[],gender,int)'),
    await can('public', 'next_free_slots(uuid[],gender,int)')], [true, true, false]);
  const cfg = async n => (await one('select proconfig, provolatile, prosecdef from pg_proc where proname = $1', [n]));
  assert.deepEqual((await cfg('_first_free_slot')).proconfig, ['search_path=public']);
  assert.equal((await cfg('_first_free_slot')).provolatile, 's');
  assert.deepEqual((await cfg('next_free_slots')).proconfig, ['search_path=public']);
  // anon can still ask
  const r = await as(db, null, 'select * from next_free_slots($1::uuid[], $2::gender, 14)', [[W.A.id], 'male']);
  assert.equal(r.rows.length, 1);
});
