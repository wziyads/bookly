import type { Session } from '../types';
import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

type Listener = (event: string, session: { user: { id: string; phone?: string } } | null) => void;

function fakeClient(over: Record<string, unknown> = {}) {
  let listener: Listener | null = null;
  const unsubscribe = jest.fn(() => { listener = null; });
  const auth = {
    onAuthStateChange: (cb: Listener) => { listener = cb; return { data: { subscription: { unsubscribe } } }; },
    getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
    ...over,
  };
  const inFn = jest.fn(async () => ({ data: [] as unknown, error: null as unknown }));
  const select = jest.fn(() => ({ in: inFn }));
  const from = jest.fn(() => ({ select }));
  const client = { auth, rpc: jest.fn(), from } as unknown as Client;
  return { client, emit: (e: string, s: { user: { id: string; phone?: string } } | null) => listener?.(e, s), auth, from, select, inFn };
}
const sess = (id: string) => ({ user: { id, phone: '966500000101' } });
const make = (c: Client) => createSupabaseBackend('http://x', 'k', c);
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };

describe('onAuthChange', () => {
  test('reports every event that changes the user, not repeats', () => {
    const f = fakeClient();
    const got: (Session | null)[] = [];
    make(f.client).onAuthChange((s) => got.push(s));
    f.emit('INITIAL_SESSION', sess('u1'));
    expect(got).toEqual([{ userId: 'u1', phone: '+966500000101' }]);
    f.emit('TOKEN_REFRESHED', sess('u1'));
    expect(got).toHaveLength(1);
    f.emit('SIGNED_OUT', null);
    expect(got[1]).toBeNull();
    f.emit('TOKEN_REFRESHED', sess('u1'));
    expect(got).toHaveLength(3);
  });
  test('a session that appears after null through TOKEN_REFRESHED is reported', () => {
    const f = fakeClient();
    const cb = jest.fn();
    make(f.client).onAuthChange(cb);
    f.emit('INITIAL_SESSION', null);
    f.emit('TOKEN_REFRESHED', sess('u2'));
    expect(cb).toHaveBeenLastCalledWith({ userId: 'u2', phone: '+966500000101' });
  });
  test('unsubscribe stops callbacks', () => {
    const f = fakeClient();
    const cb = jest.fn();
    const off = make(f.client).onAuthChange(cb);
    off();
    f.emit('SIGNED_IN', sess('u1'));
    expect(cb).not.toHaveBeenCalled();
  });
  test('a throwing listener does not propagate', () => {
    const f = fakeClient();
    make(f.client).onAuthChange(() => { throw new Error('boom'); });
    expect(() => f.emit('SIGNED_IN', sess('u1'))).not.toThrow();
  });
});

describe('getSession', () => {
  test('an invalid refresh token means signed out', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }) });
    expect(await make(f.client).getSession()).toBeNull();
  });
  test('a retryable fetch error is network', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' } }) });
    expect(await codeOf(make(f.client).getSession())).toBe('network');
  });
});

describe('signing out and dead sessions', () => {
  const offline = { name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' };
  test('signOut resolves when the server call fails but the local session is gone', async () => {
    const f = fakeClient({ signOut: jest.fn(async () => ({ error: offline })), getSession: jest.fn(async () => ({ data: { session: null }, error: null })) });
    await expect(make(f.client).signOut()).resolves.toBeUndefined();
  });
  test('signOut still fails while a session is stored', async () => {
    const f = fakeClient({ signOut: jest.fn(async () => ({ error: offline })), getSession: jest.fn(async () => ({ data: { session: sess('u1') }, error: null })) });
    expect(await codeOf(make(f.client).signOut())).toBe('network');
  });
  test('a dead stored session is auth_required', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }) });
    expect(await codeOf(make(f.client).getProfile())).toBe('auth_required');
  });
  test('a network failure reading the session stays network', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: offline }) });
    expect(await codeOf(make(f.client).getProfile())).toBe('network');
  });
});

describe('database replies', () => {
  const rpcReply = (reply: unknown) => {
    const f = fakeClient({ getSession: async () => ({ data: { session: sess('u1') }, error: null }) });
    (f.client.rpc as jest.Mock).mockResolvedValue(reply);
    return make(f.client);
  };
  test('a failed fetch is network', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'TypeError: Network request failed' }, status: 0 }).myBookings(true))).toBe('network');
  });
  test('401 is auth_required', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'JWT expired' }, status: 401 }).myBookings(true))).toBe('auth_required');
  });
  // Plan 53: a visitor's call to a signed-in-only function is refused at the door (PostgREST answers 401 to the anon role).
  test('a visitor refused at the door (permission denied, 401) is auth_required, on calls that do not check the session first', async () => {
    const denied = { data: null, error: { code: '42501', message: 'permission denied for function create_booking' }, status: 401 };
    const b = rpcReply(denied);
    expect(await codeOf(b.myBookings(true))).toBe('auth_required');
    expect(await codeOf(b.createBooking({ serviceId: 's', start: '2026-11-22T06:00:00Z' }))).toBe('auth_required');
    expect(await codeOf(b.cancelBooking('bk'))).toBe('auth_required');
  });
  test('an APP code in the message is kept', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'APP:staff_busy' }, status: 400 }).createBooking({ serviceId: 's', start: '2026-11-22T06:00:00Z' }))).toBe('staff_busy');
  });
  test('a permission error is unknown', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'permission denied for table staff' }, status: 403 }).myBookings(true))).toBe('unknown');
  });
});

test('deleting the account: one database call, then a local sign-out whose failure does not undo the success', async () => {
  const signOut = jest.fn(async () => { throw new Error('network'); });
  const { client } = fakeClient({ getSession: jest.fn(async () => ({ data: { session: { user: { id: 'u1' } } }, error: null })), signOut });
  (client.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });
  await expect(make(client).deleteAccount()).resolves.toBeUndefined();
  expect(client.rpc).toHaveBeenCalledWith('delete_my_account');
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
});

describe('home visits', () => {
  const signedIn = () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: sess('u1') }, error: null }) });
    (f.client.rpc as jest.Mock).mockResolvedValue({ data: [], error: null });
    return f;
  };

  test('slots at home ask the database with p_at_home; slots at the business send exactly what they did before', async () => {
    const { client } = signedIn();
    const b = make(client);
    await b.slotsOnDate({ serviceId: 's', day: '2026-11-23', gender: 'male' });
    expect(client.rpc).toHaveBeenLastCalledWith('slots_on_date', { p_service_id: 's', p_date: '2026-11-23', p_person_gender: 'male', p_staff_id: undefined });
    await b.slotsOnDate({ serviceId: 's', day: '2026-11-23', gender: 'male', staffId: 'm', atHome: true });
    expect(client.rpc).toHaveBeenLastCalledWith('slots_on_date', {
      p_service_id: 's', p_date: '2026-11-23', p_person_gender: 'male', p_staff_id: 'm', p_at_home: true,
    });
    await b.slotsOnDate({ serviceId: 's', day: '2026-11-23', gender: 'male', atHome: false });
    expect((client.rpc as jest.Mock).mock.lastCall[1]).not.toHaveProperty('p_at_home');
  });

  test('a home booking sends the location and the address; a booking at the business does not mention them', async () => {
    const { client } = signedIn();
    (client.rpc as jest.Mock).mockResolvedValue({ data: 'booking-1', error: null });
    const b = make(client);
    await b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z' });
    expect((client.rpc as jest.Mock).mock.lastCall[1]).not.toHaveProperty('p_at_home');
    expect(await b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z', home: { lat: 26.33, lng: 43.97, address: ' حي الريان ' } }))
      .toBe('booking-1');
    expect(client.rpc).toHaveBeenLastCalledWith('create_booking', expect.objectContaining({
      p_service_id: 's', p_at_home: true, p_home_lat: 26.33, p_home_lng: 43.97, p_home_address: 'حي الريان',
    }));
  });

  test('the database refusals arrive as their own codes', async () => {
    const { client } = signedIn();
    const b = make(client);
    for (const c of ['home_unavailable', 'no_location', 'address_required', 'out_of_area'] as const) {
      (client.rpc as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: `APP:${c}` }, status: 400 });
      expect(await codeOf(b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z', home: { lat: 26.3, lng: 43.9, address: 'x' } }))).toBe(c);
    }
  });
});

describe('group bookings', () => {
  const signedIn = () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: sess('u1') }, error: null }) });
    (f.client.rpc as jest.Mock).mockResolvedValue({ data: [], error: null });
    return f;
  };

  test('group times ask group_slots with each person\'s service and gender; the starts come back sorted, as ISO', async () => {
    const { client } = signedIn();
    (client.rpc as jest.Mock).mockResolvedValue({ data: [{ start_at: '2026-11-23T10:00:00+03:00' }, { start_at: '2026-11-23T09:30:00+03:00' }], error: null });
    const b = make(client);
    expect(await b.groupSlots({
      businessId: 'b', day: '2026-11-23', arrangement: 'together', people: [{ serviceId: 's1', gender: 'female' }, { serviceId: 's2', gender: null }],
    })).toEqual(['2026-11-23T06:30:00.000Z', '2026-11-23T07:00:00.000Z']);
    expect(client.rpc).toHaveBeenLastCalledWith('group_slots', {
      p_business_id: 'b', p_date: '2026-11-23', p_arrangement: 'together',
      p_people: [{ service_id: 's1', gender: 'female' }, { service_id: 's2', gender: null }],
    });
    (client.rpc as jest.Mock).mockClear();
    expect(await codeOf(b.groupSlots({ businessId: 'b', day: '2026-02-30', arrangement: 'together', people: [] }))).toBe('invalid');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  test('a group booking sends every person (the booker as self) and the notes; the group id comes back', async () => {
    const { client } = signedIn();
    (client.rpc as jest.Mock).mockResolvedValue({ data: 'group-1', error: null });
    expect(await make(client).createGroupBooking({
      businessId: 'b', start: '2026-11-23T07:00:00.000Z', arrangement: 'sequence', notes: ' بوابة ٢ ',
      people: [{ serviceId: 's1', name: '', gender: 'female', self: true }, { serviceId: 's2', name: ' نورة ', gender: 'female', self: false }],
    })).toBe('group-1');
    expect(client.rpc).toHaveBeenLastCalledWith('create_group_booking', {
      p_business_id: 'b', p_start: '2026-11-23T07:00:00.000Z', p_arrangement: 'sequence', p_notes: 'بوابة ٢',
      p_people: [{ service_id: 's1', name: '', gender: 'female', self: true }, { service_id: 's2', name: 'نورة', gender: 'female', self: false }],
    });
  });

  test('the database refusals arrive as their own codes', async () => {
    const { client } = signedIn();
    const b = make(client);
    for (const c of ['group_unavailable', 'duplicate', 'person_busy', 'gender_section', 'staff_busy'] as const) {
      (client.rpc as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: `APP:${c}` }, status: 400 });
      expect(await codeOf(b.createGroupBooking({
        businessId: 'b', start: '2026-11-23T07:00:00.000Z', arrangement: 'together',
        people: [{ serviceId: 's1', name: 'A', gender: 'female', self: false }, { serviceId: 's1', name: 'B', gender: 'female', self: false }],
      }))).toBe(c);
    }
  });

  /** A stand-in for supabase-js's query builder: every chain resolves to `reply(table, columns)`. */
  const fakeFrom = (reply: (table: string, cols: string) => unknown, columns: string[] = []) => jest.fn((table: string) => {
    let cols = '';
    const chain: Record<string, unknown> = {};
    const done = () => Promise.resolve(reply(table, cols));
    Object.assign(chain, {
      select: (c: string) => { cols = c; columns.push(c); return chain; },
      eq: () => chain, in: () => chain, order: () => chain,
      maybeSingle: done,
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => done().then(ok, bad),
    });
    return chain;
  });
  const BIZ_ROW = {
    id: 'b', name_ar: 'ص', name_en: '', category_slug: 'event_service', city_id: 'c', district: '', serves: 'women', description: '', address: '',
    phone: null, lat: null, lng: null, closes_for_prayer: false, prayer_minutes: 30, max_days_ahead: 30, cancel_free_hours: 2, home_visits: false, home_fee: 0,
  };
  const withBusiness = (row: Record<string, unknown>) => {
    const { client } = signedIn();
    const columns: { table: string; cols: string }[] = [];
    const from = fakeFrom((table) => (table === 'businesses' ? { data: row, error: null } : { data: [], error: null }));
    (client as unknown as { from: unknown }).from = jest.fn((table: string) => {
      const chain = from(table) as { select: (c: string) => unknown };
      const select = chain.select;
      chain.select = (c: string) => { columns.push({ table, cols: c }); return select(c); };
      return chain;
    });
    return { b: make(client), columns };
  };

  test('a business says whether it takes groups, read with the business row (0034 is live)', async () => {
    const on = withBusiness({ ...BIZ_ROW, group_bookings: true });
    expect((await on.b.getBusiness('b')).groupBookings).toBe(true);
    // One businesses select, and it names the column.
    const selects = on.columns.filter((c) => c.table === 'businesses');
    expect(selects).toHaveLength(1);
    expect(selects[0].cols.split(', ')).toContain('group_bookings');
    const off = withBusiness({ ...BIZ_ROW, group_bookings: false });
    expect((await off.b.getBusiness('b')).groupBookings).toBe(false);
  });
});

describe('search filters', () => {
  const rpcOf = (f: ReturnType<typeof fakeClient>) => f.client.rpc as unknown as jest.Mock;
  test('an unset search sends the old parameters only', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [], error: null });
    await make(f.client).searchBusinesses({ query: 'x' });
    const [name, args] = rpcOf(f).mock.calls[0];
    expect(name).toBe('search_businesses');
    for (const k of ['p_district', 'p_home_visit', 'p_min_rating']) expect(args).not.toHaveProperty(k);
  });
  test('a blank district is unset: the old parameters only', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [], error: null });
    await make(f.client).searchBusinesses({ district: '  ' });
    expect(rpcOf(f).mock.calls[0][1]).not.toHaveProperty('p_district');
  });
  test('set filters are sent', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [], error: null });
    await make(f.client).searchBusinesses({ district: 'الصفراء', homeVisit: true, minRating: 4 });
    expect(rpcOf(f).mock.calls[0][1]).toMatchObject({ p_district: 'الصفراء', p_home_visit: true, p_min_rating: 4 });
  });
  test('searchDistricts maps rows to options (the English label is empty before 0063)', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [{ district: 'حي الصفراء' }], error: null });
    expect(await make(f.client).searchDistricts('city-1')).toEqual([{ district: 'حي الصفراء', districtEn: '' }]);
    expect(rpcOf(f)).toHaveBeenCalledWith('search_districts', { p_city_id: 'city-1' });
  });
});

describe('myBookings categories', () => {
  const row = (id: string, business_id: string) => ({
    id, business_id, business_name_ar: 'ص', business_name_en: 'S', business_phone: null, district: 'د',
    cancel_free_hours: 2, service_name_ar: 'قص', service_name_en: 'Cut', staff_name: 'خالد',
    starts_at: '2026-11-22T09:00:00+00:00', ends_at: '2026-11-22T09:30:00+00:00', price: '45.00',
    status: 'confirmed', for_self: true, person_name: 'سارة', late_cancel: false, notes: '',
    at_home: false, travel_fee: '0.00', home_address: null, home_lat: null, home_lng: null,
  });
  const rpcOf = (f: ReturnType<typeof fakeClient>) => f.client.rpc as unknown as jest.Mock;
  test('each booking carries its business category; a business missing from the read gets null', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [row('k1', 'A'), row('k2', 'B'), row('k3', 'A')], error: null });
    f.inFn.mockResolvedValue({ data: [{ id: 'A', category_slug: 'barber' }], error: null });
    const list = await make(f.client).myBookings(true);
    expect(list.map((b) => b.categorySlug)).toEqual(['barber', null, 'barber']);
    expect(f.from).toHaveBeenCalledWith('businesses');
    expect(f.select).toHaveBeenCalledWith('id, category_slug');
    expect(f.inFn).toHaveBeenCalledWith('id', ['A', 'B']);
  });
  test('a failed category read never fails the list', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [row('k1', 'A'), row('k2', 'B')], error: null });
    f.inFn.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const list = await make(f.client).myBookings(true);
    expect(list.map((b) => b.id)).toEqual(['k1', 'k2']);
    expect(list.map((b) => b.categorySlug)).toEqual([null, null]);
  });
  test('a category read that throws never fails the list', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [row('k1', 'A')], error: null });
    f.inFn.mockRejectedValue(new Error('offline'));
    expect((await make(f.client).myBookings(true)).map((b) => b.categorySlug)).toEqual([null]);
  });
  test('each read asks for one page of 50 at the given offset (Plan 41)', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [], error: null });
    await make(f.client).myBookings(false, 100);
    expect(rpcOf(f)).toHaveBeenLastCalledWith('my_bookings', { p_upcoming: false, p_limit: 50, p_offset: 100 });
    await make(f.client).myBookings(true);
    expect(rpcOf(f)).toHaveBeenLastCalledWith('my_bookings', { p_upcoming: true, p_limit: 50, p_offset: 0 });
  });
  test('an empty list makes no category read', async () => {
    const f = fakeClient();
    rpcOf(f).mockResolvedValue({ data: [], error: null });
    expect(await make(f.client).myBookings(true)).toEqual([]);
    expect(f.from).not.toHaveBeenCalled();
  });
});
