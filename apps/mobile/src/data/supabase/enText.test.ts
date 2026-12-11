import type { Client } from './client';
import { toAdminBusiness, type AdminBusinessRow } from './admin';
import { toBusinessDetail, toBusinessSummary, toMyBooking } from './mappers';
import { toVenueBooking, type MyVenueBookingRow } from './venueRows';
import { createSupabaseBackend } from './supabaseBackend';
import { EN_TEXT_LIVE } from './enText';
import { toSettingsRow } from './bizMappers';

// Plan 52 (0063): a business's district and description in English, behind a gate until the migration is live.

const BUSINESS_ROW = {
  id: 'b', name_ar: 'ص', name_en: '', category_slug: 'barber', city_id: 'c', district: 'حي الصفراء', serves: 'men', description: 'وصف',
  address: '', phone: null, lat: null, lng: null, closes_for_prayer: true, prayer_minutes: 30, max_days_ahead: 60,
  cancel_free_hours: 2, home_visits: false, home_fee: 0, home_radius_km: 10, group_bookings: false,
};
const SETTINGS_ROW = {
  ...BUSINESS_ROW, cr_number: '1010123456', status: 'approved', hide_staff_photos: false, jumuah_minutes: 60, slot_interval_min: 15,
  min_notice_min: 30, home_travel_min: 30,
};

/** A stand-in client that records every select and update on `businesses`; `extra` is added to the businesses row it returns. */
function fake(extra: Record<string, unknown> = {}) {
  const selects: string[] = [];
  const updates: Record<string, unknown>[] = [];
  const from = (table: string) => {
    let updating = false;
    const chain: Record<string, unknown> = {};
    const reply = () => {
      if (updating) return { data: [{ id: 'b' }], error: null };
      if (table === 'businesses') return { data: { ...BUSINESS_ROW, ...SETTINGS_ROW, ...extra }, error: null };
      return { data: [], error: null };
    };
    Object.assign(chain, {
      select: (c: string) => { if (table === 'businesses') selects.push(c); return chain; },
      update: (v: Record<string, unknown>) => { updating = true; if (table === 'businesses') updates.push(v); return chain; },
      eq: () => chain, in: () => chain, order: () => chain,
      maybeSingle: () => Promise.resolve(reply()),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(reply()).then(ok, bad),
    });
    return chain;
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: jest.fn(), from,
  } as unknown as Client;
  return { client, selects, updates };
}
const cols = (s: string) => s.split(',').map((x) => x.trim());

test('the gates are open: 0063 to 0069 are live (2026-12-11)', () => {
  expect(EN_TEXT_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake().client).capabilities).toEqual({ enText: true, closeBusiness: true, reviewReports: true, businessReports: true, waiting: true, staffTitleEn: false });
});

describe('with the gate closed (a database without 0063)', () => {
  const closed = { enText: false };
  test('the business page and the settings never select the English columns', async () => {
    const f = fake();
    const b = createSupabaseBackend('http://x', 'k', f.client, closed);
    const detail = await b.getBusiness('b');
    await b.biz.getSettings('b');
    expect(f.selects.length).toBeGreaterThanOrEqual(2);
    for (const s of f.selects) expect(s).not.toMatch(/district_en|description_en/);
    expect(detail).toMatchObject({ districtEn: '', descriptionEn: '' });
  });

  test('an update never sends them, even if the patch has them', async () => {
    const f = fake();
    const b = createSupabaseBackend('http://x', 'k', f.client, closed);
    await b.biz.updateSettings('b', { districtEn: 'Al Safra', descriptionEn: 'Fast', description: 'وصف جديد' });
    expect(f.updates).toEqual([{ description: 'وصف جديد' }]);
    await b.biz.updateSettings('b', { districtEn: 'Al Safra' });
    expect(f.updates).toHaveLength(1); // nothing left to write
  });

  test('a settings row reads as empty English text', async () => {
    const b = createSupabaseBackend('http://x', 'k', fake().client, closed);
    expect(await b.biz.getSettings('b')).toMatchObject({ districtEn: '', descriptionEn: '' });
  });
});

describe('with the gate open (0063 live)', () => {
  const open = (extra = {}) => {
    const f = fake(extra);
    return { f, b: createSupabaseBackend('http://x', 'k', f.client, { enText: true }) };
  };
  test('capabilities say so, the columns are selected and mapped', async () => {
    const { f, b } = open({ district_en: 'Al Safra', description_en: 'Fast service' });
    expect(b.capabilities.enText).toBe(true);
    const detail = await b.getBusiness('b');
    const settings = await b.biz.getSettings('b');
    for (const s of f.selects) expect(cols(s)).toEqual(expect.arrayContaining(['district_en', 'description_en']));
    expect(detail).toMatchObject({ districtEn: 'Al Safra', descriptionEn: 'Fast service' });
    expect(settings).toMatchObject({ districtEn: 'Al Safra', descriptionEn: 'Fast service' });
  });
  test('an update sends them', async () => {
    const { f, b } = open();
    await b.biz.updateSettings('b', { districtEn: 'Al Safra', descriptionEn: '' });
    expect(f.updates).toEqual([{ district_en: 'Al Safra', description_en: '' }]);
  });
  test('the districts come with both labels, and a function without district_en gives an empty English one', async () => {
    const f = fake();
    (f.client as unknown as { rpc: unknown }).rpc = jest.fn(async () => ({ data: [{ district: 'حي الصفراء', district_en: 'Al Safra' }, { district: 'حي النخيل' }], error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client);
    expect(await b.searchDistricts('c')).toEqual([{ district: 'حي الصفراء', districtEn: 'Al Safra' }, { district: 'حي النخيل', districtEn: '' }]);
  });
});

describe('row mappers accept rows with or without the English text', () => {
  test('toSettingsRow keeps the English columns only for a database that has them', () => {
    expect(toSettingsRow({ districtEn: 'X', descriptionEn: 'Y' })).toEqual({});
    expect(toSettingsRow({ districtEn: 'X', descriptionEn: 'Y' }, true)).toEqual({ district_en: 'X', description_en: 'Y' });
  });
  test('search rows', () => {
    const row = { business_id: 'b', name_ar: 'ص', name_en: '', category_slug: 'barber', city_id: 'c', district: 'د', serves: 'men' as const,
      min_price: null, has_female_staff: false, cover_path: null };
    expect(toBusinessSummary(row).districtEn).toBe('');
    expect(toBusinessSummary({ ...row, district_en: 'D' }).districtEn).toBe('D');
    expect(toBusinessSummary({ ...row, district_en: null }).districtEn).toBe('');
  });
  test('business detail', () => {
    const parts = { business: { ...BUSINESS_ROW, serves: 'men' as const, home_fee: 0 }, sections: [], services: [], staff: [], staffServices: [], shifts: [] };
    expect(toBusinessDetail(parts)).toMatchObject({ districtEn: '', descriptionEn: '' });
    expect(toBusinessDetail({ ...parts, business: { ...parts.business, district_en: 'D', description_en: 'E' } })).toMatchObject({ districtEn: 'D', descriptionEn: 'E' });
  });
  test('my bookings and venue bookings', () => {
    const row = {
      id: 'k1', business_id: 'b', business_name_ar: 'ص', business_name_en: 'S', business_phone: null, district: 'د',
      cancel_free_hours: 2, service_name_ar: 'قص', service_name_en: 'Cut', staff_name: 'خالد',
      starts_at: '2026-11-22T09:00:00+00:00', ends_at: '2026-11-22T09:30:00+00:00', price: '45.00',
      status: 'confirmed' as const, for_self: true, person_name: 'سارة', late_cancel: false, notes: '',
      at_home: false, travel_fee: '0.00', home_address: null, home_lat: null, home_lng: null,
    };
    expect(toMyBooking(row).districtEn).toBe('');
    expect(toMyBooking({ ...row, district_en: 'D' }).districtEn).toBe('D');
    const venue: MyVenueBookingRow = {
      id: 'v', business_id: 'b', business_name_ar: 'ق', business_name_en: null, business_phone: null, district: null, venue_type: 'hall',
      cancel_free_hours: 48, session_id: 's', session_name_ar: 'سهرة', session_name_en: null, event_date: '2030-01-09',
      starts_at: '2030-01-09T16:00:00+00:00', ends_at: '2030-01-09T20:00:00+00:00', status: 'confirmed', guests: 10, price_lines: [], total: 0,
      notes: null, terms_id: null, terms_version: null, terms_accepted_at: null, late_cancel: false, cancelled_at: null, created_at: '2030-01-01T00:00:00+00:00',
    };
    expect(toVenueBooking(venue).districtEn).toBe('');
    expect(toVenueBooking({ ...venue, district_en: 'D' }).districtEn).toBe('D');
  });
  test('admin business rows', () => {
    const row: AdminBusinessRow = {
      business_id: 'b', name_ar: 'ص', name_en: '', category_slug: 'barber', city_id: 'c', district: 'د', serves: 'men', status: 'approved',
      status_note: '', cr_number: '1010123456', phone: null, owner_name: 'م', owner_phone: null, services: 1, staff: 1, photos: 0, upcoming: 0,
      created_at: '2026-11-01T00:00:00Z',
    };
    expect(toAdminBusiness(row).districtEn).toBe('');
    expect(toAdminBusiness({ ...row, district_en: 'D' }).districtEn).toBe('D');
  });
});
