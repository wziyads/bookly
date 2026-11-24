import type { Client } from './client';
import { toSettingsRow } from './bizMappers';
import { createSupabaseBackend } from './supabaseBackend';

const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };

function client(session: { user: { id: string } } | null, rpc = jest.fn()) {
  return { auth: { getSession: async () => ({ data: { session }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, rpc } as unknown as Client;
}

test('signed out, business calls are auth_required before reaching the server', async () => {
  const rpc = jest.fn();
  const b = createSupabaseBackend('http://x', 'k', client(null, rpc));
  expect(await codeOf(b.biz.myBusinesses())).toBe('auth_required');
  expect(await codeOf(b.biz.bookings('b', '2026-11-22T00:00:00Z', '2026-11-23T00:00:00Z'))).toBe('auth_required');
  expect(rpc).not.toHaveBeenCalled();
});

test('server failures arrive as app codes; check-constraint errors are invalid', async () => {
  const rpc = jest.fn()
    .mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'APP:shift_overlap' } })
    .mockResolvedValueOnce({ data: null, error: { code: '23514', message: 'violates check constraint' } })
    .mockRejectedValueOnce(new TypeError('Network request failed'));
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  expect(await codeOf(b.biz.setShifts('s', 'regular', []))).toBe('shift_overlap');
  expect(await codeOf(b.biz.setShifts('s', 'regular', []))).toBe('invalid');
  expect(await codeOf(b.biz.myInvites())).toBe('network');
});

test('set_staff_shifts receives exactly weekday, start and end', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  await b.biz.setShifts('s', 'ramadan', [{ weekday: 1, start: '20:00', end: '02:00', extra: 1 } as never]);
  expect(rpc).toHaveBeenCalledWith('set_staff_shifts', { p_staff_id: 's', p_schedule: 'ramadan', p_shifts: [{ weekday: 1, start: '20:00', end: '02:00' }] });
});

test('a business name is required before anything is sent', async () => {
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }));
  expect(await codeOf(b.biz.registerBusiness({ nameAr: ' ', nameEn: '', categorySlug: 'barber', cityId: 'c', serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' })))
    .toBe('name_required');
});

test('photo urls keep only the paths the server signed', async () => {
  const createSignedUrls = jest.fn().mockResolvedValue({
    data: [{ path: 'business/b/1.jpg', signedUrl: 'https://x/1', error: null }, { path: 'staff/s/p.jpg', signedUrl: '', error: 'Object not found' }],
    error: null,
  });
  const c = client({ user: { id: 'u' } });
  (c as unknown as { storage: unknown }).storage = { from: () => ({ createSignedUrls }) };
  const b = createSupabaseBackend('http://x', 'k', c);
  expect(await b.photoUrls(['business/b/1.jpg', 'staff/s/p.jpg'])).toEqual({ 'business/b/1.jpg': 'https://x/1' });
  expect(createSignedUrls).toHaveBeenCalledWith(['business/b/1.jpg', 'staff/s/p.jpg'], 3600);
  expect(await b.photoUrls([])).toEqual({});
});

describe('group bookings in settings', () => {
  const ROW = {
    id: 'b', name_ar: 'ص', name_en: '', description: '', district: '', address: '', phone: null, lat: null, lng: null,
    category_slug: 'event_service', city_id: 'c', serves: 'women', cr_number: '1010123456', status: 'approved', hide_staff_photos: false,
    closes_for_prayer: true, prayer_minutes: 30, jumuah_minutes: 60, slot_interval_min: 15, min_notice_min: 30,
    max_days_ahead: 60, cancel_free_hours: 2, home_visits: false, home_radius_km: 10, home_fee: 0, home_travel_min: 30,
  };
  /** Settings reads and writes over a stand-in query builder; `group` is the row's group_bookings. */
  function settingsClient(group: boolean) {
    const columns: { table: string; cols: string }[] = [];
    const updates: Record<string, unknown>[] = [];
    const from = (table: string) => {
      let updating = false;
      const chain: Record<string, unknown> = {};
      const reply = () => {
        if (updating) return { data: [{ id: 'b' }], error: null };
        if (table === 'businesses') return { data: { ...ROW, group_bookings: group }, error: null };
        return { data: [], error: null };
      };
      Object.assign(chain, {
        select: (c: string) => { columns.push({ table, cols: c }); return chain; },
        update: (v: Record<string, unknown>) => { updating = true; updates.push(v); return chain; },
        eq: () => chain, order: () => chain,
        maybeSingle: () => Promise.resolve(reply()),
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(reply()).then(ok, bad),
      });
      return chain;
    };
    const c = client({ user: { id: 'u' } });
    (c as unknown as { from: unknown }).from = from;
    return { b: createSupabaseBackend('http://x', 'k', c), columns, updates };
  }

  test('read with the settings row (0034 is live)', async () => {
    const on = settingsClient(true);
    expect((await on.b.biz.getSettings('b')).groupBookings).toBe(true);
    // One businesses select, and it names the column.
    const selects = on.columns.filter((c) => c.table === 'businesses');
    expect(selects).toHaveLength(1);
    expect(selects[0].cols.split(', ')).toContain('group_bookings');
    expect((await settingsClient(false).b.biz.getSettings('b')).groupBookings).toBe(false);
  });

  test('a save sends the switch only when the patch has it', async () => {
    const s = settingsClient(false);
    await s.b.biz.updateSettings('b', { prayerMinutes: 20 });
    expect(s.updates[0]).toEqual({ prayer_minutes: 20 });
    await s.b.biz.updateSettings('b', { groupBookings: true });
    expect(s.updates[1]).toEqual({ group_bookings: true });
  });
});

// Plan 18: the list of the caller's businesses carries each one's category (from businesses, which owners and staff read),
// so business mode knows a venue without waiting on its settings; when that read fails the category is left unknown.
test("my businesses come with their category; if the categories cannot be read they are unknown, the list still comes", async () => {
  const ROWS = [{ business_id: 'b1', name_ar: 'قاعة', name_en: '', status: 'approved', role: 'owner', staff_id: null, status_note: '' },
    { business_id: 'b2', name_ar: 'صالون', name_en: '', status: 'approved', role: 'staff', staff_id: 's1', status_note: '' }];
  const rpc = jest.fn().mockResolvedValue({ data: ROWS, error: null });
  const reads: unknown[][] = [];
  const from = jest.fn(() => {
    const c: Record<string, unknown> = {};
    c.select = (...a: unknown[]) => { reads.push(['select', ...a]); return c; };
    c.in = (...a: unknown[]) => { reads.push(['in', ...a]); return Promise.resolve({ data: [{ id: 'b1', category_slug: 'venue' }, { id: 'b2', category_slug: 'barber' }], error: null }); };
    return c;
  });
  const b = createSupabaseBackend('http://x', 'k', { ...client({ user: { id: 'u' } }, rpc), from } as unknown as Client);
  expect((await b.biz.myBusinesses()).map((x) => [x.id, x.categorySlug])).toEqual([['b1', 'venue'], ['b2', 'barber']]);
  expect(from).toHaveBeenCalledWith('businesses');
  expect(reads).toEqual([['select', 'id, category_slug'], ['in', 'id', ['b1', 'b2']]]);

  const failing = jest.fn(() => ({ select: () => ({ in: () => Promise.resolve({ data: null, error: { code: '42501', message: 'denied' } }) }) }));
  const b2 = createSupabaseBackend('http://x', 'k', { ...client({ user: { id: 'u' } }, rpc), from: failing } as unknown as Client);
  expect((await b2.biz.myBusinesses()).map((x) => [x.id, x.categorySlug])).toEqual([['b1', null], ['b2', null]]);
});

// Plan 18: a function the project does not have yet (PostgREST PGRST202, Postgres 42883) is 'not_supported', so a screen
// can leave out what the project cannot do and still show every other failure.
test('a missing function arrives as not_supported; other unknown failures stay unknown', async () => {
  const rpc = jest.fn()
    .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.clinic_pet_records' } })
    .mockResolvedValueOnce({ data: null, error: { code: '42883', message: 'function clinic_pet_records(uuid, uuid) does not exist' } })
    .mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'internal' } });
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  expect(await codeOf(b.biz.clinicPetRecords('b', 'p'))).toBe('not_supported');
  expect(await codeOf(b.biz.clinicPetRecords('b', 'p'))).toBe('not_supported');
  expect(await codeOf(b.biz.clinicPetRecords('b', 'p'))).toBe('unknown');
});

test('resubmit calls resubmit_business with the business id', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  await b.biz.resubmit('biz-1');
  expect(rpc).toHaveBeenCalledWith('resubmit_business', { p_business_id: 'biz-1' });
});

test('the Arabic name and CR are written as name_ar and cr_number', async () => {
  expect(toSettingsRow({ nameAr: 'اسم', crNumber: '2020303040' })).toEqual({ name_ar: 'اسم', cr_number: '2020303040' });
});
