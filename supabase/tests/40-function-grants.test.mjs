import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectVisitorRefused as raises } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 53: which public functions the visitor (anon) and a signed-in user (authenticated) may execute.
// Like the table matrix in 11-grants.test.mjs, this is exact: a function added by a later migration that
// is not listed here fails the test, so its grants have to be decided on purpose.
const db = await makeDb();
const F = await seedFixture(db);

// Open to visitors: browsing; unregister_push_token (a session that expired before sign-out still lets the device
// remove its own token, 0027); and helpers that row-level-security and storage policies call while
// evaluating a visitor's query (a policy needs EXECUTE on every function it calls).
const OPEN_TO_VISITORS = `
  search_businesses search_districts available_slots slots_on_date next_free_slots group_slots venue_availability
  business_reviews review_summaries day_is_full
  is_admin is_business_owner is_business_staff is_business_visible staff_business_id
  photo_readable photo_insertable photo_writable pet_photo_writable
  normalize_phone
  unregister_push_token`.trim().split(/\s+/);

// Signed-in only: each of these raises for a visitor anyway; closing the door makes that a hard stop.
const SIGNED_IN_ONLY = `
  admin_businesses admin_reviews admin_save_category admin_save_city admin_set_business_status
  admin_set_period admin_set_review_hidden create_booking create_group_booking create_venue_booking
  delete_my_account my_bookings my_venue_bookings my_packages my_pet_records save_pet_record
  delete_pet_record my_reviewable_bookings submit_review register_push_token
  set_my_photo_visible my_staff_invites answer_staff_invite leave_staff my_businesses resubmit_business
  business_bookings business_venue_bookings business_clients business_packages client_history
  client_venue_history clinic_pet_records save_clinic_record close_package save_package create_walk_in
  set_booking_status set_venue_booking_status set_client_note set_service_staff set_staff_services
  set_staff_shifts owner_reviews reply_to_review publish_venue_terms save_venue_addon save_venue_override
  delete_venue_override save_venue_prices save_venue_section save_venue_session set_site_visits
  close_business closing_summary report_review my_review delete_my_review admin_keep_review admin_remove_reply
  admin_set_reviewer_blocked report_business admin_business_reports admin_keep_business
  wait_for_day stop_waiting my_waiting`.trim().split(/\s+/);

test('function privileges match the matrix exactly', async () => {
  // Functions an extension installed (btree_gist's operator support) are not ours to decide.
  const r = await db.query(`
    select p.proname n,
           has_function_privilege('anon', p.oid, 'execute') a,
           has_function_privilege('authenticated', p.oid, 'execute') u
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`);
  const actual = { anon: [], authenticated: [] };
  for (const { n, a, u } of r.rows) {
    if (a) actual.anon.push(n);
    if (u) actual.authenticated.push(n);
  }
  const sort = x => [...new Set(x)].sort();
  assert.deepEqual(sort(actual.anon), sort(OPEN_TO_VISITORS));
  assert.deepEqual(sort(actual.authenticated), sort([...OPEN_TO_VISITORS, ...SIGNED_IN_ONLY]));
});

test('the lists name real functions and do not overlap', async () => {
  const names = (await db.query(`select distinct proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public'`)).rows.map(r => r.n);
  for (const n of [...OPEN_TO_VISITORS, ...SIGNED_IN_ONLY]) assert.ok(names.includes(n), n);
  assert.equal(new Set([...OPEN_TO_VISITORS, ...SIGNED_IN_ONLY]).size, OPEN_TO_VISITORS.length + SIGNED_IN_ONLY.length);
});

// The text writers are internal: only the database's own jobs call them (0027, 0035, 0070).
test('the notification text functions are closed to clients', async () => {
  for (const n of ['_notif_text', '_notif_words', '_bidi_iso', '_bidi_line']) {
    const r = (await db.query(`select has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = $1`, [n])).rows;
    assert.ok(r.length >= 1, n);
    for (const x of r) assert.deepEqual(x, { a: false, u: false }, n);
  }
});

test('a visitor is refused at the door; a signed-in user still gets through', async () => {
  await raises(as(db, null, 'select * from my_bookings()'));
  await raises(as(db, null, 'select * from admin_businesses(null)'));
  // the exception: a signed-out device may still remove its own push token
  await as(db, null, 'select unregister_push_token($1)', ['t']);
  await raises(as(db, null, 'select register_push_token($1, $2)', ['ExponentPushToken[x]', 'ios']));
  assert.deepEqual((await as(db, F.CUST_M, 'select * from my_bookings()')).rows, []);
  assert.ok((await as(db, F.ADMIN, 'select * from admin_businesses(null)')).rows.length >= 0);
  // browsing stays open to visitors
  assert.ok((await as(db, null, 'select * from search_districts($1)', [F.BURAYDAH])).rows.length >= 0);
});

// The second layer, now that a visitor never gets this far: every function's own check still refuses a call with no user.
// As the authenticated role with no uid, so the grant lets the call in and only the function can refuse it.
test('behind the door, each signed-in-only function still refuses a call with no user', async () => {
  const sigs = (await db.query(`
    select p.proname n, array(select format_type(t, null) from unnest(p.proargtypes) with ordinality u(t, i) order by i) args
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = any($1)`, [SIGNED_IN_ONLY])).rows;
  assert.equal(sigs.length, SIGNED_IN_ONLY.length);
  const got = {};
  for (const { n, args } of sigs) {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role authenticated`);
    try {
      await db.query(`select * from ${n}(${args.map(t => `null::${t}`).join(', ')})`);
      got[n] = 'no error';
    } catch (e) {
      got[n] = e.message;
    } finally {
      await db.exec('reset role');
    }
  }
  const wrong = Object.entries(got).filter(([, m]) => !m.includes('APP:auth_required'));
  assert.deepEqual(wrong, []);
});
