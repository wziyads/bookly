import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 33 (0055): a venue's hall customers (venue_bookings) are its clients. business_clients counts their hall bookings
// with their ordinary ones, by phone; any hall booking means the client is not a visitor. client_venue_history gives the
// owner one phone's hall bookings, as business_venue_bookings shows them. set_client_note accepts a hall-only customer.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(98);
const V_STAFF = uid(96); // linked to the venue's staff member in the owner-only check
const V2_OWNER = uid(93);
const HALL = uid(94); // books the hall only
await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [V_OWNER, V_STAFF, V2_OWNER]);
// The hall customer's number reaches the sign-up trigger in its local form: the profile stores it normalised, and so do
// the hall bookings made from it (create_venue_booking copies the profile's phone, as create_booking does for one's own).
await db.query(`insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
                values ($1, '050 000 0052', now(), '{"full_name": "Hall Guest"}')`, [HALL]);
const M_PHONE = '+966500000050';
const F_PHONE = '+966500000051';
const H_PHONE = '+966500000052';
const TIE_PHONE = '+966500000053';
await db.query('update profiles set phone = $2 where id = $1', [F.CUST_M, M_PHONE]);
await db.query('update profiles set phone = $2 where id = $1', [F.CUST_F, F_PHONE]);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);

// A venue with a priced evening session in both sections and site visits (as 47-visit-attention and 50-visitors-reason).
const venue = async (owner, cr) => (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
   values ($1, 'venue', 'قاعة الياسمين', 'Jasmine Hall', $2, $3, 'both', 'approved', 'hall', 36500, 30, 0, false, 30, 48)
   returning id`, [owner, F.BURAYDAH, cr])).id;
const V = await venue(V_OWNER, '1010000098');
const sec = async g => (await one('select id from sections where business_id = $1 and gender = $2', [V, g])).id;
const MEN = await sec('male');
const WOMEN = await sec('female');
await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
await call(V_OWNER, 'select save_venue_section($1, 400)', [WOMEN]);
const EVENING = (await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5) as id',
  [V, 'سهرة', 'Evening', '19:00', '02:00'])).rows[0].id;
await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [EVENING, MEN, 5000, 8000]);
await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [EVENING, WOMEN, 6000, 9000]);
const sup = (await one(
  `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'سعد', 'male') returning id`, [V, MEN])).id;
await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [sup]);
await call(V_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [V, [sup]]);
const VISIT = (await one(`select id from services where business_id = $1 and section_id = $2 and kind = 'site_visit'`, [V, MEN])).id;
const SUN = '2030-01-06';

const visit = async (who, time, day = SUN) => (await call(who,
  'select create_booking(p_service_id => $1, p_start => $2, p_staff_id => $3) as id',
  [VISIT, `${day}T${time}:00+03:00`, sup])).rows[0].id;
// A hall booking through the app's path; the hall's days below are not Sundays, so they never meet a visit.
const hall = async (who, date, sections = [MEN], notes = '') => (await call(who,
  `select create_venue_booking(p_business_id => $1, p_date => $2::date, p_session_id => $3, p_section_ids => $4::uuid[],
     p_guests => 50, p_notes => $5) as id`, [V, date, EVENING, sections, notes])).rows[0].id;
// A hall booking written as the database owner (no sections): an earlier one, or one without a number.
const rawHall = async (business, session, phone, name, start, status) => (await one(
  `insert into venue_bookings (business_id, session_id, event_date, starts_at, ends_at, status, person_name, person_phone,
     guests, total, session_name_ar)
   values ($1, $2, ($5::timestamptz at time zone 'Asia/Riyadh')::date, $5::timestamptz, $5::timestamptz + interval '4 hours',
           $6, $4, $3, 10, 0, 'سهرة') returning id`, [business, session, phone, name, start, status])).id;
const setHall = (id, status) => db.query('update venue_bookings set status = $2 where id = $1', [id, status]);
const startOf = async id => (await one('select starts_at from venue_bookings where id = $1', [id])).starts_at;
const clientsOf = async (who, business, search = null) =>
  (await call(who, 'select * from business_clients($1, $2)', [business, search])).rows;
const client = async phone => (await clientsOf(V_OWNER, V)).find(c => c.phone === phone);
const history = async (who, business, phone) =>
  (await call(who, 'select * from client_venue_history($1, $2)', [business, phone])).rows;

const H = {}; // the hall customer's bookings, by name

test('a hall-only customer is a client, counted by the same rules, and not a visitor', async () => {
  H.h1 = await hall(HALL, '2030-01-07', [MEN], 'الكوشة بيضاء'); // confirmed, ahead
  H.h2 = await hall(HALL, '2030-01-08');
  H.h3 = await hall(HALL, '2030-01-09');
  await setHall(H.h2, 'completed');
  await setHall(H.h3, 'no_show');
  H.h4 = await hall(HALL, '2030-01-10');
  await call(HALL, 'select set_venue_booking_status($1, $2)', [H.h4, 'cancelled_by_customer']);
  H.old = await rawHall(V, EVENING, H_PHONE, 'Hall Guest', '2029-12-01T19:00:00+03:00', 'completed');
  // a hall booking without a number (the booker's account deleted, as 0041 does) is nobody's
  await rawHall(V, EVENING, null, 'عميل محذوف', '2029-12-02T19:00:00+03:00', 'completed');
  assert.equal((await one('select person_phone from venue_bookings where id = $1', [H.h1])).person_phone, H_PHONE);

  const rows = await clientsOf(V_OWNER, V);
  assert.deepEqual(rows.map(c => c.phone), [H_PHONE]);
  const [h] = rows;
  // visits: two completed; one no-show; one confirmed ahead (the cancelled one counts for nothing but the client);
  // the last visit is the latest completed one
  assert.deepEqual([h.name, h.visits, h.no_shows, h.upcoming, h.note, h.visitor], ['Hall Guest', 2, 1, 1, '', false]);
  assert.equal(h.last_visit.getTime(), (await startOf(H.h2)).getTime());
});

test('a visitor who books the hall is no longer one; the counts take both kinds, the name the latest row of either', async () => {
  const v = await visit(F.CUST_M, '19:00');
  let m = await client(M_PHONE);
  assert.deepEqual([m.name, m.upcoming, m.visitor], ['Customer M', 1, true]);
  const mh = await hall(F.CUST_M, '2030-01-14');
  m = await client(M_PHONE);
  assert.deepEqual([m.name, m.visits, m.no_shows, m.upcoming, m.last_visit, m.visitor], ['Customer M', 0, 0, 2, null, false]);
  // the visit done, the hall a no-show
  await db.query(`update bookings set status = 'completed' where id = $1`, [v]);
  await setHall(mh, 'no_show');
  m = await client(M_PHONE);
  assert.deepEqual([m.visits, m.no_shows, m.upcoming, m.visitor], [1, 1, 0, false]);
  assert.equal(m.last_visit.getTime(), new Date(`${SUN}T19:00:00+03:00`).getTime());
  // corrected to completed: two visits, the last one the hall's
  await setHall(mh, 'completed');
  m = await client(M_PHONE);
  assert.deepEqual([m.visits, m.no_shows, m.upcoming], [2, 0, 0]);
  assert.equal(m.last_visit.getTime(), (await startOf(mh)).getTime());
  // the hall row starts latest, so it names the client; a later visit names them again
  await db.query(`update venue_bookings set person_name = 'محمد' where id = $1`, [mh]);
  assert.equal((await client(M_PHONE)).name, 'محمد');
  await visit(F.CUST_M, '19:00', '2030-01-20');
  m = await client(M_PHONE);
  assert.deepEqual([m.name, m.upcoming, m.visitor], ['Customer M', 1, false]);

  // a hall booking of any status ends the tag: hers is cancelled, and counts for nothing else
  await visit(F.CUST_F, '19:30');
  assert.equal((await client(F_PHONE)).visitor, true);
  const fh = await hall(F.CUST_F, '2030-01-15', [WOMEN]);
  await call(F.CUST_F, 'select set_venue_booking_status($1, $2)', [fh, 'cancelled_by_customer']);
  const f = await client(F_PHONE);
  assert.deepEqual([f.name, f.visits, f.no_shows, f.upcoming, f.last_visit, f.visitor], ['Customer F', 0, 0, 1, null, false]);
});

test('a barber\'s clients are as before: hall bookings elsewhere never count', async () => {
  await call(F.CUST_M, 'select create_booking($1, $2, $3)', [F.HAIRCUT, `${SUN}T09:00:00+03:00`, F.S1]);
  assert.deepEqual(await clientsOf(F.OWNER, F.BARBER), [{
    phone: M_PHONE, name: 'Customer M', visits: 0, no_shows: 0, upcoming: 1, last_visit: null, note: '', visitor: false,
  }]);
  // 0054's text beside the new one: the same rows for a business without hall bookings, whatever the search and page
  const src = readFileSync(new URL('../migrations/0054_visitors_reason.sql', import.meta.url), 'utf8');
  const from = src.indexOf('create function business_clients(');
  const old = src.slice(from, src.indexOf('end $$;', from) + 'end $$;'.length);
  await db.exec(old.replace('create function business_clients(', 'create function business_clients_0054('));
  await db.exec('grant execute on function business_clients_0054(uuid, text, int, int) to authenticated');
  try {
    // a second client there: his guest, with her own number
    await call(F.CUST_M, 'select create_booking($1, $2, $3, $4, $5, $6)',
      [F.HAIRCUT, `${SUN}T17:00:00+03:00`, F.S2, 'Omar', '0551234567', 'male']);
    for (const [q, limit, offset] of [[null, 50, 0], ['cust', 50, 0], ['omar', 50, 0], ['0050', 50, 0], ['nobody', 50, 0],
      [null, 1, 1]]) {
      const args = [F.BARBER, q, limit, offset];
      assert.deepEqual((await call(F.OWNER, 'select * from business_clients($1, $2, $3, $4)', args)).rows,
        (await call(F.OWNER, 'select * from business_clients_0054($1, $2, $3, $4)', args)).rows, `search ${q}`);
    }
  } finally { await db.exec('drop function business_clients_0054(uuid, text, int, int)'); }
});

test('client_venue_history: the phone\'s hall bookings at this venue, every status, latest first, unmasked', async () => {
  const rows = await history(V_OWNER, V, H_PHONE);
  assert.deepEqual(rows.map(r => [r.id, r.status]), [
    [H.h4, 'cancelled_by_customer'], [H.h3, 'no_show'], [H.h2, 'completed'], [H.h1, 'confirmed'], [H.old, 'completed']]);
  // the columns and values of business_venue_bookings as the owner sees it (cancelled included)
  const shown = await call(V_OWNER, 'select * from business_venue_bookings($1, $2, $3, true)',
    [V, '2030-01-01T00:00:00+03:00', '2030-02-01T00:00:00+03:00']);
  const mine = await call(V_OWNER, 'select * from client_venue_history($1, $2)', [V, H_PHONE]);
  assert.deepEqual(mine.fields.map(f => f.name), shown.fields.map(f => f.name));
  for (const r of rows.slice(0, 4)) assert.deepEqual(r, shown.rows.find(s => s.id === r.id));
  const h1 = rows.find(r => r.id === H.h1);
  assert.deepEqual([h1.person_first_name, h1.person_name, h1.person_phone, h1.notes, h1.session_name_ar, h1.guests],
    ['Hall', 'Hall Guest', H_PHONE, 'الكوشة بيضاء', 'سهرة', 50]);
  // the number in any form the app may hold it
  for (const p of ['0500000052', '٠٥٠٠٠٠٠٠٥٢', '050-000-0052', '966500000052']) {
    assert.deepEqual((await history(V_OWNER, V, p)).map(r => r.id), rows.map(r => r.id), p);
  }
  assert.deepEqual(await history(V_OWNER, V, '+966599999999'), []);
  assert.deepEqual(await history(V_OWNER, V, null), []);
  // two starting together: by id
  const t1 = await rawHall(V, EVENING, TIE_PHONE, 'Tie', '2029-11-01T19:00:00+03:00', 'completed');
  const t2 = await rawHall(V, EVENING, TIE_PHONE, 'Tie', '2029-11-01T19:00:00+03:00', 'cancelled_by_business');
  assert.deepEqual((await history(V_OWNER, V, TIE_PHONE)).map(r => r.id), [t1, t2].sort());
  // only this venue's: the same number at another venue is that venue's
  const V2 = await venue(V2_OWNER, '1010000093');
  const S2 = (await one(`insert into venue_sessions (business_id, name_ar, start_time, end_time)
                          values ($1, 'سهرة', '19:00', '23:00') returning id`, [V2])).id;
  const other = await rawHall(V2, S2, H_PHONE, 'Hall Guest', '2030-02-01T19:00:00+03:00', 'confirmed');
  assert.deepEqual((await history(V_OWNER, V, H_PHONE)).map(r => r.id), rows.map(r => r.id));
  assert.deepEqual((await history(V2_OWNER, V2, H_PHONE)).map(r => r.id), [other]);
  assert.deepEqual((await clientsOf(V2_OWNER, V2)).map(c => [c.phone, c.upcoming, c.visitor]), [[H_PHONE, 1, false]]);
  const h = await client(H_PHONE);
  assert.deepEqual([h.visits, h.no_shows, h.upcoming], [2, 1, 1]);
});

test('client_venue_history is the owner\'s: a linked staff member, another owner and the customer are refused', async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [V_STAFF, sup]);
  try {
    // staff do see the venue's bookings, masked
    const seen = await call(V_STAFF, 'select person_name from business_venue_bookings($1, $2, $3)',
      [V, '2030-01-01T00:00:00+03:00', '2030-02-01T00:00:00+03:00']);
    assert.ok(seen.rows.length > 0 && seen.rows.every(r => r.person_name === null));
    await expectCode(history(V_STAFF, V, H_PHONE), 'forbidden');
    await expectCode(clientsOf(V_STAFF, V), 'forbidden');
  } finally { await db.query('update staff set profile_id = null where id = $1', [sup]); }
  await expectCode(history(F.OWNER, V, H_PHONE), 'forbidden');
  await expectCode(history(V2_OWNER, V, H_PHONE), 'forbidden');
  await expectCode(history(HALL, V, H_PHONE), 'forbidden');
  await expectCode(history(V_OWNER, uid(999), H_PHONE), 'forbidden');
  await expectCode(history(null, V, H_PHONE), 'auth_required');
  await expectCode(history(null, uid(999), H_PHONE), 'auth_required');
});

test('business_clients: the search finds a hall-only customer by name and digits; the order and pages are as before', async () => {
  const found = async q => (await call(V_OWNER, 'select phone, visitor from business_clients($1, $2)', [V, q])).rows;
  for (const q of ['hall guest', 'GUEST', '  Hall ', '500000052', '٥٠٠٠٠٠٠٥٢', '0052']) {
    assert.deepEqual(await found(q), [{ phone: H_PHONE, visitor: false }], q);
  }
  assert.deepEqual(await found('nobody'), []);
  // last visit latest first (none last), then the name, then the phone
  const all = await clientsOf(V_OWNER, V);
  const key = c => [c.last_visit === null ? 1 : 0, -(c.last_visit?.getTime() ?? 0), c.name, c.phone];
  const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 4; i++) { if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; } return 0; };
  assert.deepEqual(all.map(c => c.phone), [...all].sort(cmp).map(c => c.phone));
  assert.deepEqual(all.map(c => c.phone).sort(), [M_PHONE, F_PHONE, H_PHONE, TIE_PHONE].sort());
  const page = async (limit, offset) => (await call(V_OWNER, 'select phone from business_clients($1, null, $2, $3)',
    [V, limit, offset])).rows.map(r => r.phone);
  assert.deepEqual([...await page(2, 0), ...await page(2, 2)], all.map(c => c.phone));
  assert.deepEqual(await page(0, -5), all.slice(0, 1).map(c => c.phone));
});

test('set_client_note: a hall-only customer can be given a note; a number unknown to this venue still cannot', async () => {
  await call(V_OWNER, 'select set_client_note($1, $2, $3)', [V, '0500000052', 'يفضل القسم الرجالي']);
  assert.equal((await client(H_PHONE)).note, 'يفضل القسم الرجالي');
  await expectCode(call(V_OWNER, 'select set_client_note($1, $2, $3)', [V, '+966599999999', 'x']), 'not_found');
  // hall bookings at another venue are that venue's
  const V2 = (await one('select id from businesses where owner_id = $1', [V2_OWNER])).id;
  await call(V2_OWNER, 'select set_client_note($1, $2, $3)', [V2, H_PHONE, 'x']);
  await expectCode(call(F.OWNER, 'select set_client_note($1, $2, $3)', [F.BARBER, H_PHONE, 'x']), 'not_found');
  await expectCode(call(V_OWNER, 'select set_client_note($1, $2, $3)', [V2, H_PHONE, 'x']), 'forbidden');
});

test('one of each function, with the same result, grants and settings', async () => {
  const fn = async name => (await db.query(
    `select p.oid::regprocedure::text sig, pg_get_function_result(p.oid) res, p.proacl::text[] acl, p.prosecdef,
            p.provolatile, p.proconfig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = $1`, [name])).rows;
  const ACL = ['anon=X/postgres', 'authenticated=X/postgres', 'postgres=X/postgres'];
  const clients = await fn('business_clients');
  assert.equal(clients.length, 1);
  assert.equal(clients[0].sig, 'business_clients(uuid,text,integer,integer)');
  assert.equal(clients[0].res, 'TABLE(phone text, name text, visits integer, no_shows integer, upcoming integer, '
    + 'last_visit timestamp with time zone, note text, visitor boolean)');
  assert.deepEqual([...clients[0].acl].sort(), ACL);
  assert.deepEqual([clients[0].prosecdef, clients[0].provolatile, clients[0].proconfig], [true, 's', ['search_path=public']]);

  const hist = await fn('client_venue_history');
  assert.equal(hist.length, 1);
  assert.equal(hist[0].sig, 'client_venue_history(uuid,text)');
  assert.equal(hist[0].res, (await fn('business_venue_bookings'))[0].res);
  assert.deepEqual([...hist[0].acl].sort(), ACL);
  assert.deepEqual([...hist[0].acl].sort(), [...(await fn('client_history'))[0].acl].sort());
  assert.deepEqual([hist[0].prosecdef, hist[0].provolatile, hist[0].proconfig], [true, 's', ['search_path=public']]);

  const note = await fn('set_client_note');
  assert.equal(note.length, 1);
  assert.equal(note[0].sig, 'set_client_note(uuid,text,text)');
  assert.deepEqual([...note[0].acl].sort(), ACL);
  assert.deepEqual([note[0].prosecdef, note[0].provolatile, note[0].proconfig], [true, 'v', ['search_path=public']]);
  assert.equal((await fn('client_history')).length, 1);
});
