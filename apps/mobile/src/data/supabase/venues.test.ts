import type { Client } from './client';
import { requestLog } from './requestLog';
import { createSupabaseBackend } from './supabaseBackend';
import { toBizVenueBooking, toPriceLines, toVenueAvailability, toVenueBooking } from './venueRows';

// Plan 17: the live venue methods call 0041's functions and read its tables.
const BIZ = '00000000-0000-4000-8000-0000000000dd';
const MEN = '00000000-0000-4000-8000-0000000000a1';
const WOMEN = '00000000-0000-4000-8000-0000000000a2';
const EVE = '00000000-0000-4000-8000-0000000000e1';
const TERMS = '00000000-0000-4000-8000-0000000000f1';
const SOUND = '00000000-0000-4000-8000-0000000000c1';
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };

/** A query chain that records its calls and resolves to the table's rows. */
function chain(rows: unknown, calls: unknown[][]) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit', 'in', 'update']) c[m] = (...a: unknown[]) => { calls.push([m, ...a]); return c; };
  c.maybeSingle = () => Promise.resolve({ data: Array.isArray(rows) ? rows[0] ?? null : rows, error: null });
  c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res);
  return c;
}
function fake(opts: { rpc?: (fn: string, args: unknown) => { data: unknown; error: unknown }; tables?: Record<string, unknown>; signedIn?: boolean } = {}) {
  const calls: Record<string, unknown[][]> = {};
  const rpc = jest.fn(async (fn: string, args: unknown) => (opts.rpc ?? (() => ({ data: [], error: null })))(fn, args));
  const client = {
    auth: {
      getSession: async () => ({ data: { session: opts.signedIn === false ? null : { user: { id: 'u' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc,
    from: jest.fn((table: string) => chain(opts.tables?.[table] ?? [], (calls[table] ??= []))),
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client), rpc, calls };
}

const LINES = [
  { type: 'section', section_id: MEN, gender: 'male', price_kind: 'weekend', amount: 7000 },
  { type: 'addon', addon_id: SOUND, name_ar: 'صوت', name_en: 'Sound', unit_price: 1500, per_guest: false, quantity: 1, amount: 1500 },
  { type: 'mystery' },
];
const MY_ROW = {
  id: 'k1', business_id: BIZ, business_name_ar: 'قاعة', business_name_en: null, business_phone: null, district: null, venue_type: 'hall',
  cancel_free_hours: 48, session_id: EVE, session_name_ar: 'سهرة', session_name_en: 'Evening', event_date: '2026-11-26',
  starts_at: '2026-11-26T16:00:00+00:00', ends_at: '2026-11-26T22:00:00+00:00', status: 'confirmed', guests: 120, price_lines: LINES,
  total: '8500.00', notes: null, terms_id: TERMS, terms_version: 2, terms_accepted_at: '2026-11-22T06:00:00+00:00', late_cancel: false,
  cancelled_at: null, created_at: '2026-11-22T06:00:00+00:00',
};

describe('live venues', () => {
  test('rows map: times to HH:MM and ISO, numbers from numeric text, unknown price lines left out', () => {
    expect(toVenueAvailability({
      session_id: EVE, session_name_ar: 'سهرة', session_name_en: null, start_time: '19:00:00', end_time: '01:00:00',
      starts_at: '2026-11-26T16:00:00+00:00', ends_at: '2026-11-26T22:00:00+00:00', section_id: MEN, section_gender: 'male', capacity: 300,
      price: '7000.00', price_kind: 'weekend', free: true, reason: null,
    })).toEqual({
      sessionId: EVE, sessionNameAr: 'سهرة', sessionNameEn: '', startTime: '19:00', endTime: '01:00', start: '2026-11-26T16:00:00.000Z',
      end: '2026-11-26T22:00:00.000Z', sectionId: MEN, sectionGender: 'male', capacity: 300, price: 7000, priceKind: 'weekend', free: true, reason: null,
    });
    expect(toPriceLines(LINES)).toHaveLength(2);
    expect(toPriceLines(null)).toEqual([]);
    expect(toVenueBooking(MY_ROW)).toMatchObject({ businessNameEn: '', district: '', day: '2026-11-26', total: 8500, notes: '', termsVersion: 2, venueType: 'hall' });
  });

  test('the venue page reads its tables: sections men first, active sessions with "from" prices, add-ons and the newest terms', async () => {
    const f = fake({ tables: {
      sections: [{ id: WOMEN, gender: 'female', capacity: 400 }, { id: MEN, gender: 'male', capacity: 300 }],
      venue_sessions: [{ id: EVE, name_ar: 'سهرة', name_en: 'Evening', start_time: '19:00:00', end_time: '01:00:00', active: true }],
      venue_prices: [{ session_id: EVE, section_id: MEN, weekday_price: '5000.00', weekend_price: 7000 }, { session_id: 'old', section_id: MEN, weekday_price: 1, weekend_price: 1 }],
      venue_addons: [{ id: SOUND, name_ar: 'صوت', name_en: null, price: '1500.00', per_guest: false, active: true }],
      venue_terms: [{ id: TERMS, version: 2, body: 'الشروط', created_at: '2026-11-01T00:00:00+00:00' }],
    } });
    const v = await f.b.getVenue(BIZ);
    expect(v.sections.map((s) => s.gender)).toEqual(['male', 'female']);
    expect(v.sessions).toEqual([{ id: EVE, nameAr: 'سهرة', nameEn: 'Evening', start: '19:00', end: '01:00', active: true,
      prices: [{ sectionId: MEN, weekday: 5000, weekend: 7000 }], fromPrice: 5000 }]);
    expect(v.addons).toEqual([{ id: SOUND, nameAr: 'صوت', nameEn: '', price: 1500, perGuest: false, active: true }]);
    expect(v.terms).toEqual({ id: TERMS, version: 2, body: 'الشروط', createdAt: '2026-11-01T00:00:00.000Z' });
    expect(f.calls.venue_sessions).toContainEqual(['eq', 'active', true]);
    expect(f.calls.venue_terms).toContainEqual(['limit', 1]);
  });

  test('availability, booking, my bookings and cancelling call 0041 with every argument; a bad day is refused first', async () => {
    const f = fake({ rpc: (fn) => ({ data: fn === 'create_venue_booking' ? 'k1' : fn === 'my_venue_bookings' ? [MY_ROW] : [], error: null }) });
    expect(await f.b.venueAvailability(BIZ, '2026-11-26')).toEqual([]);
    expect(f.rpc).toHaveBeenLastCalledWith('venue_availability', { p_business_id: BIZ, p_date: '2026-11-26' });
    const calls = f.rpc.mock.calls.length;
    expect(await codeOf(f.b.venueAvailability(BIZ, '2026-02-30'))).toBe('invalid');
    expect(f.rpc.mock.calls.length).toBe(calls);

    expect(await f.b.createVenueBooking({
      businessId: BIZ, day: '2026-11-26', sessionId: EVE, sectionIds: [MEN, WOMEN], guests: 120, addonIds: [SOUND], termsId: TERMS, notes: ' زفاف ', expectedTotal: 8500,
    })).toBe('k1');
    expect(f.rpc).toHaveBeenLastCalledWith('create_venue_booking', {
      p_business_id: BIZ, p_date: '2026-11-26', p_session_id: EVE, p_section_ids: [MEN, WOMEN], p_guests: 120, p_addons: [SOUND],
      p_terms_id: TERMS, p_notes: 'زفاف', p_expected_total: 8500,
    });
    expect((await f.b.myVenueBookings(false))[0]).toMatchObject({ id: 'k1', total: 8500 });
    expect(f.rpc).toHaveBeenLastCalledWith('my_venue_bookings', { p_upcoming: false, p_limit: 50, p_offset: 0 });
    await f.b.myVenueBookings(false, 100);
    expect(f.rpc).toHaveBeenLastCalledWith('my_venue_bookings', { p_upcoming: false, p_limit: 50, p_offset: 100 });
    await f.b.myVenueBookings(true);
    expect(f.rpc).toHaveBeenLastCalledWith('my_venue_bookings', { p_upcoming: true, p_limit: 50, p_offset: 0 });
    await f.b.cancelVenueBooking('k1');
    expect(f.rpc).toHaveBeenLastCalledWith('set_venue_booking_status', { p_id: 'k1', p_status: 'cancelled_by_customer' });
  });

  test('refusals arrive as their codes; signed out needs sign-in before the server is asked', async () => {
    for (const c of ['section_busy', 'price_changed', 'terms_changed', 'over_capacity']) {
      const refused = fake({ rpc: () => ({ data: null, error: { message: `APP:${c}`, code: 'P0001' } }) });
      expect(await codeOf(refused.b.createVenueBooking({
        businessId: BIZ, day: '2026-11-26', sessionId: EVE, sectionIds: [MEN], guests: 1, addonIds: [], termsId: null, expectedTotal: 0,
      }))).toBe(c);
    }
    const out = fake({ signedIn: false });
    expect(await codeOf(out.b.myVenueBookings(true))).toBe('auth_required');
    expect(await codeOf(out.b.cancelVenueBooking('k1'))).toBe('auth_required');
    expect(out.rpc).not.toHaveBeenCalled();
  });

  test('a venue page reads the type and amenities for a venue only', async () => {
    const base = { id: BIZ, name_ar: 'قاعة', name_en: '', city_id: 'c', district: '', serves: 'both', description: '', address: '', phone: null, lat: null,
      lng: null, closes_for_prayer: false, prayer_minutes: 0, max_days_ahead: 365, cancel_free_hours: 48, home_visits: false, home_fee: 0, home_radius_km: 10,
      group_bookings: false, venue_type: 'istiraha', amenities: ['pool', 'wifi'] };
    const venue = fake({ tables: { businesses: [{ ...base, category_slug: 'venue' }] } });
    expect(await venue.b.getBusiness(BIZ)).toMatchObject({ venueType: 'istiraha', amenities: ['pool', 'wifi'] });
    expect(venue.calls.businesses).toContainEqual(['select', 'venue_type, amenities']);
    const barber = fake({ tables: { businesses: [{ ...base, category_slug: 'barber' }] } });
    const detail = await barber.b.getBusiness(BIZ);
    expect(detail.venueType).toBeUndefined();
    expect(barber.calls.businesses.some((c) => c[0] === 'select' && String(c[1]).includes('venue_type'))).toBe(false);
  });
});

describe('live venues for the business', () => {
  test("a non-venue's config reads its sections only; a venue's reads 0041's tables, inactive sessions and add-ons included", async () => {
    const barber = fake({ tables: { businesses: [{ category_slug: 'barber' }], sections: [{ id: MEN, gender: 'male' }] } });
    expect(await barber.b.biz.venueConfig(BIZ)).toEqual({ venueType: null, amenities: [], sections: [{ id: MEN, gender: 'male', capacity: null }],
      sessions: [], overrides: [], addons: [], terms: null });
    expect(barber.calls.venue_sessions).toBeUndefined();

    const venue = fake({ tables: {
      businesses: [{ category_slug: 'venue', venue_type: 'hall', amenities: ['stage'] }],
      sections: [{ id: MEN, gender: 'male', capacity: 300 }],
      venue_sessions: [{ id: EVE, name_ar: 'سهرة', name_en: '', start_time: '19:00:00', end_time: '01:00:00', active: false }],
      venue_prices: [], venue_addons: [{ id: SOUND, name_ar: 'صوت', name_en: '', price: 1, per_guest: true, active: false }],
      venue_price_overrides: [{ id: 'o1', starts_on: '2027-05-16', ends_on: '2027-05-19', session_id: EVE, section_id: null, closed: false, price: '15000.00', label: 'عيد الأضحى' }],
      venue_terms: [],
    } });
    const c = await venue.b.biz.venueConfig(BIZ);
    expect(c).toMatchObject({ venueType: 'hall', amenities: ['stage'], terms: null });
    expect(c.sessions[0]).toMatchObject({ active: false, fromPrice: null });
    expect(c.addons[0]).toMatchObject({ active: false, perGuest: true });
    expect(c.overrides).toEqual([{ id: 'o1', startsOn: '2027-05-16', endsOn: '2027-05-19', sessionId: EVE, sectionId: null, closed: false, price: 15000, label: 'عيد الأضحى' }]);
    expect(venue.calls.venue_sessions).not.toContainEqual(['eq', 'active', true]);
  });

  test("the owner's writes call 0041's functions with every argument; the type and amenities update the business's row", async () => {
    const f = fake({ rpc: () => ({ data: 'id1', error: null }), tables: { businesses: [{ id: BIZ }] } });
    await f.b.biz.saveVenueDetails(BIZ, { venueType: 'chalet', amenities: ['pool'] });
    expect(f.calls.businesses).toContainEqual(['update', { venue_type: 'chalet', amenities: ['pool'] }]);
    await f.b.biz.saveVenueCapacity(MEN, 250);
    expect(f.rpc).toHaveBeenLastCalledWith('save_venue_section', { p_section_id: MEN, p_capacity: 250 });
    expect(await f.b.biz.saveVenueSession(BIZ, { nameAr: 'سهرة', nameEn: 'Evening', start: '19:00', end: '01:00' })).toBe('id1');
    expect(f.rpc).toHaveBeenLastCalledWith('save_venue_session', {
      p_business_id: BIZ, p_name_ar: 'سهرة', p_name_en: 'Evening', p_start_time: '19:00', p_end_time: '01:00', p_active: true, p_id: null,
    });
    await f.b.biz.saveVenuePrices(EVE, MEN, null, null);
    expect(f.rpc).toHaveBeenLastCalledWith('save_venue_prices', { p_session_id: EVE, p_section_id: MEN, p_weekday_price: null, p_weekend_price: null });
    await f.b.biz.saveVenueOverride(BIZ, { id: 'o1', startsOn: '2027-05-16', endsOn: '2027-05-16', sessionId: null, sectionId: WOMEN, closed: true, price: 5, label: 'العيد' });
    expect(f.rpc).toHaveBeenLastCalledWith('save_venue_override', {
      p_business_id: BIZ, p_starts_on: '2027-05-16', p_ends_on: '2027-05-16', p_session_id: null, p_section_id: WOMEN, p_closed: true, p_price: null,
      p_label: 'العيد', p_id: 'o1',
    });
    await f.b.biz.deleteVenueOverride('o1');
    expect(f.rpc).toHaveBeenLastCalledWith('delete_venue_override', { p_id: 'o1' });
    await f.b.biz.saveVenueAddon(BIZ, { id: SOUND, nameAr: 'صوت', nameEn: '', price: 1500, perGuest: false, active: false });
    expect(f.rpc).toHaveBeenLastCalledWith('save_venue_addon', {
      p_business_id: BIZ, p_name_ar: 'صوت', p_name_en: '', p_price: 1500, p_per_guest: false, p_active: false, p_id: SOUND,
    });
    await f.b.biz.publishVenueTerms(BIZ, 'الشروط');
    expect(f.rpc).toHaveBeenLastCalledWith('publish_venue_terms', { p_business_id: BIZ, p_body: 'الشروط' });
    await f.b.biz.setVenueBookingStatus('k1', 'no_show');
    expect(f.rpc).toHaveBeenLastCalledWith('set_venue_booking_status', { p_id: 'k1', p_status: 'no_show' });
  });

  test("the business's bookings come from business_venue_bookings; staff rows have no name, number or notes", async () => {
    const row = { id: 'k1', session_id: EVE, session_name_ar: 'سهرة', session_name_en: null, event_date: '2026-11-26', starts_at: '2026-11-26T16:00:00+00:00',
      ends_at: '2026-11-26T22:00:00+00:00', status: 'confirmed', person_first_name: 'سلمان', person_name: null, person_phone: null, guests: 450,
      price_lines: LINES, total: 8500, notes: null, terms_version: 1, terms_accepted_at: null, late_cancel: false, cancelled_at: null,
      created_at: '2026-11-20T06:00:00+00:00' };
    expect(toBizVenueBooking(row)).toMatchObject({ personFirstName: 'سلمان', personName: null, notes: null, sessionNameEn: '', priceLines: [{}, {}] });
    const f = fake({ rpc: () => ({ data: [row], error: null }) });
    expect(await f.b.biz.venueBookings(BIZ, 'a', 'b', true)).toHaveLength(1);
    expect(f.rpc).toHaveBeenLastCalledWith('business_venue_bookings', { p_business_id: BIZ, p_from: 'a', p_to: 'b', p_include_cancelled: true });
    const refused = fake({ rpc: () => ({ data: null, error: { message: 'APP:section_busy', code: 'P0001' } }) });
    expect(await codeOf(refused.b.biz.setVenueBookingStatus('k1', 'completed'))).toBe('section_busy');
    const out = fake({ signedIn: false });
    expect(await codeOf(out.b.biz.venueBookings(BIZ, 'a', 'b'))).toBe('auth_required');
    expect(out.rpc).not.toHaveBeenCalled();
  });

  // Plan 33 (0055): a client's hall bookings, for the venue's owner, in business_venue_bookings' columns and mapped as they are.
  test("a client's hall bookings come from client_venue_history; a server before 0055 has none to give", async () => {
    const row = { id: 'k2', session_id: EVE, session_name_ar: 'سهرة', session_name_en: 'Evening', event_date: '2026-11-26',
      starts_at: '2026-11-26T16:00:00+00:00', ends_at: '2026-11-26T22:00:00+00:00', status: 'completed', person_first_name: 'سلمان',
      person_name: 'سلمان العنزي', person_phone: '+966500000302', guests: 450, price_lines: LINES, total: '8500.00', notes: 'زفاف',
      terms_version: 2, terms_accepted_at: '2026-11-20T06:00:00+00:00', late_cancel: false, cancelled_at: null, created_at: '2026-11-20T06:00:00+00:00' };
    const f = fake({ rpc: () => ({ data: [row], error: null }) });
    const rows = await f.b.biz.clientVenueHistory(BIZ, '+966500000302');
    expect(f.rpc).toHaveBeenLastCalledWith('client_venue_history', { p_business_id: BIZ, p_phone: '+966500000302' });
    expect(rows).toEqual([toBizVenueBooking(row)]);
    expect(rows[0]).toMatchObject({ id: 'k2', day: '2026-11-26', start: '2026-11-26T16:00:00.000Z', status: 'completed', personName: 'سلمان العنزي',
      personPhone: '+966500000302', notes: 'زفاف', guests: 450, total: 8500, termsVersion: 2 });
    const refused = fake({ rpc: () => ({ data: null, error: { message: 'APP:forbidden', code: 'P0001' } }) });
    expect(await codeOf(refused.b.biz.clientVenueHistory(BIZ, '+966500000302'))).toBe('forbidden');
    const broken = fake({ rpc: () => ({ data: null, error: { message: 'internal', code: 'XX000' } }) });
    expect(await codeOf(broken.b.biz.clientVenueHistory(BIZ, '+966500000302'))).toBe('unknown');
    const out = fake({ signedIn: false });
    expect(await codeOf(out.b.biz.clientVenueHistory(BIZ, '+966500000302'))).toBe('auth_required');
    expect(out.rpc).not.toHaveBeenCalled();
  });
});

// Plan 18: a booking's accepted terms are read by their id (public while the venue is visible; nothing otherwise).
describe('accepted terms by id', () => {
  test('venueTerms reads one version from venue_terms by id, or null when it cannot be seen', async () => {
    const f = fake({ tables: { venue_terms: [{ id: TERMS, version: 1, body: 'الشروط كما قُبلت', created_at: '2026-11-01T00:00:00+00:00' }] } });
    expect(await f.b.venueTerms(TERMS)).toEqual({ id: TERMS, version: 1, body: 'الشروط كما قُبلت', createdAt: '2026-11-01T00:00:00.000Z' });
    expect(f.calls.venue_terms).toEqual([['select', 'id, version, body, created_at'], ['eq', 'id', TERMS]]);
    const none = fake({ tables: { venue_terms: [] } });
    expect(await none.b.venueTerms(TERMS)).toBeNull();
  });
});

// Plan 60: every request the venue and business-page methods make, in order and exactly as sent. The same on main, before
// these calls moved to the typed client.
describe('every venue request, exactly', () => {
  const READS = [
    ['sections', 'select', 'id, gender, capacity'], ['sections', 'eq', 'business_id', BIZ],
    ['venue_sessions', 'select', 'id, name_ar, name_en, start_time, end_time, active'], ['venue_sessions', 'eq', 'business_id', BIZ],
    ['venue_sessions', 'eq', 'active', true],
    ['venue_prices', 'select', 'session_id, section_id, weekday_price, weekend_price'], ['venue_prices', 'eq', 'business_id', BIZ],
    ['venue_addons', 'select', 'id, name_ar, name_en, price, per_guest, active'], ['venue_addons', 'eq', 'business_id', BIZ],
    ['venue_addons', 'eq', 'active', true], ['venue_addons', 'order', 'name_ar'], ['venue_addons', 'order', 'id'],
    ['venue_terms', 'select', 'id, version, body, created_at'], ['venue_terms', 'eq', 'business_id', BIZ],
    ['venue_terms', 'order', 'version', { ascending: false }], ['venue_terms', 'limit', 1],
  ];

  test("a venue's page, with terms and without; a terms version by its id", async () => {
    const terms = [{ id: TERMS, version: 2, body: 'الشروط', created_at: '2026-11-01T00:00:00+00:00' }];
    const f = requestLog((t) => (t === 'venue_terms' ? terms : []));
    expect((await f.b.getVenue(BIZ)).terms).not.toBeNull();
    expect(f.log).toEqual(READS);
    const none = requestLog();
    expect((await none.b.getVenue(BIZ)).terms).toBeNull();
    expect(none.log).toEqual(READS);
    const one = requestLog((t) => (t === 'venue_terms' ? terms : []));
    await one.b.venueTerms(TERMS);
    expect(one.log).toEqual([['venue_terms', 'select', 'id, version, body, created_at'], ['venue_terms', 'eq', 'id', TERMS], ['venue_terms', 'maybeSingle']]);
  });

  test('availability, a booking with terms and notes and one without, my bookings, cancelling', async () => {
    const f = requestLog(undefined, (fn) => (fn === 'create_venue_booking' ? 'k1' : fn === 'set_venue_booking_status' ? null : []));
    await f.b.venueAvailability(BIZ, '2026-11-26');
    await f.b.createVenueBooking({
      businessId: BIZ, day: '2026-11-26', sessionId: EVE, sectionIds: [MEN, WOMEN], guests: 120, addonIds: [SOUND], termsId: TERMS, notes: ' زفاف ', expectedTotal: 8500,
    });
    await f.b.createVenueBooking({ businessId: BIZ, day: '2026-11-27', sessionId: EVE, sectionIds: [MEN], guests: 1, addonIds: [], termsId: null, expectedTotal: 0 });
    await f.b.myVenueBookings(false);
    await f.b.myVenueBookings(false, 100);
    await f.b.myVenueBookings(true);
    await f.b.cancelVenueBooking('k1');
    expect(f.log).toEqual([
      ['rpc', 'venue_availability', `{"p_business_id":"${BIZ}","p_date":"2026-11-26"}`],
      ['rpc', 'create_venue_booking', `{"p_business_id":"${BIZ}","p_date":"2026-11-26","p_session_id":"${EVE}","p_section_ids":["${MEN}","${WOMEN}"],`
        + `"p_guests":120,"p_addons":["${SOUND}"],"p_terms_id":"${TERMS}","p_notes":"زفاف","p_expected_total":8500}`],
      ['rpc', 'create_venue_booking', `{"p_business_id":"${BIZ}","p_date":"2026-11-27","p_session_id":"${EVE}","p_section_ids":["${MEN}"],`
        + '"p_guests":1,"p_addons":[],"p_terms_id":null,"p_notes":"","p_expected_total":0}'],
      ['rpc', 'my_venue_bookings', '{"p_upcoming":false,"p_limit":50,"p_offset":0}'],
      ['rpc', 'my_venue_bookings', '{"p_upcoming":false,"p_limit":50,"p_offset":100}'],
      ['rpc', 'my_venue_bookings', '{"p_upcoming":true,"p_limit":50,"p_offset":0}'],
      ['rpc', 'set_venue_booking_status', '{"p_id":"k1","p_status":"cancelled_by_customer"}'],
    ]);
  });

  test("the business page: a pet clinic adds its size prices, a venue its type, amenities and site visits, nothing else", async () => {
    const business = { id: BIZ, name_ar: 'قاعة', name_en: '', city_id: 'c', district: '', serves: 'both', description: '', address: '', phone: null,
      lat: null, lng: null, closes_for_prayer: false, prayer_minutes: 0, max_days_ahead: 365, cancel_free_hours: 48, home_visits: false, home_fee: 0,
      home_radius_km: 10, group_bookings: false, venue_type: 'hall', amenities: ['wifi'] };
    const service = { id: 'sv', section_id: MEN, name_ar: 'خدمة', name_en: '', duration_min: 60, price: '80.00', same_gender_staff: false, home_visit: false,
      size_prices: null };
    const page = async (category: string) => {
      const f = requestLog((t) => (t === 'businesses' ? [{ ...business, category_slug: category }]
        : t === 'sections' ? [{ id: MEN, gender: 'male' }] : t === 'services' ? [service] : []));
      await f.b.getBusiness(BIZ);
      return f.log;
    };
    const plain = await page('barber');
    expect(plain.some((c) => String(c[2]).includes('size_prices') || String(c[2]).includes('venue_type') || c[2] === 'kind')).toBe(false);
    expect(await page('pet_clinic')).toEqual([...plain, ['services', 'select', 'id, size_prices'], ['services', 'eq', 'business_id', BIZ], ['services', 'eq', 'active', true]]);
    expect(await page('venue')).toEqual([
      ...plain, ['businesses', 'select', 'venue_type, amenities'], ['businesses', 'eq', 'id', BIZ], ['businesses', 'maybeSingle'],
      ['services', 'select', 'id'], ['services', 'eq', 'business_id', BIZ], ['services', 'eq', 'kind', 'site_visit'],
    ]);
  });
});
