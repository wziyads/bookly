import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';
import { toPriceLines, toVenueAvailability, toVenueBooking } from './venueRows';

// Plan 17: the live venue methods call 0041's functions and read its tables through the untyped client.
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
  for (const m of ['select', 'eq', 'order', 'limit', 'in']) c[m] = (...a: unknown[]) => { calls.push([m, ...a]); return c; };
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
    expect(f.rpc).toHaveBeenLastCalledWith('my_venue_bookings', { p_upcoming: false });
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
