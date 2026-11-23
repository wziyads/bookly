import { toBizBooking, type BizBookingRow } from './bizMappers';
import type { Client } from './client';
import { toMyBooking, type MyBookingRow } from './mappers';
import { createSupabaseBackend } from './supabaseBackend';

// Plan 19: site visits (0043) through the live backend. Everything 0043 adds is read so that the app keeps working on a
// database without it: the visit's marker (services.kind) is asked for apart, and a database that has no such column
// simply has no visits.
const BIZ = '00000000-0000-4000-8000-0000000000dd';
const MEN = '00000000-0000-4000-8000-0000000000a1';
const WOMEN = '00000000-0000-4000-8000-0000000000a2';
const VISIT = '00000000-0000-4000-8000-0000000000v1';
const VISIT_F = '00000000-0000-4000-8000-0000000000v2';
const CUT = '00000000-0000-4000-8000-0000000000c1';
const SUP = '00000000-0000-4000-8000-0000000000e1';
const SUP_F = '00000000-0000-4000-8000-0000000000e2';
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };
const NO_COLUMN = { code: '42703', message: 'column services.kind does not exist' };

type Reply = { data: unknown; error: unknown };
/**
 * A query chain that records its calls; `reply` sees them and answers (a table's rows by default). A query that filters
 * on services.kind is how the app asks for visits.
 */
function chain(table: string, reply: (table: string, calls: unknown[][]) => Reply, log: unknown[][]) {
  const calls: unknown[][] = [];
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit', 'in', 'update', 'delete', 'insert', 'neq']) {
    c[m] = (...a: unknown[]) => { calls.push([m, ...a]); log.push([m, ...a]); return c; };
  }
  const answer = () => reply(table, calls);
  c.maybeSingle = () => Promise.resolve(answer()).then((r) => ({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }));
  c.single = c.maybeSingle;
  c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(answer()).then(res, rej);
  return c;
}
function fake(opts: { tables?: Record<string, unknown>; kind?: Reply; rpc?: (fn: string, args: unknown) => Reply } = {}) {
  const calls: Record<string, unknown[][]> = {};
  const byKind = (cs: unknown[][]) => cs.some((c) => c[0] === 'eq' && c[1] === 'kind');
  const reply = (table: string, cs: unknown[][]): Reply =>
    (table === 'services' && byKind(cs) && opts.kind ? opts.kind : { data: opts.tables?.[table] ?? [], error: null });
  const rpc = jest.fn(async (fn: string, args: unknown) => (opts.rpc ?? (() => ({ data: null, error: null })))(fn, args));
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc,
    from: jest.fn((table: string) => chain(table, reply, (calls[table] ??= []))),
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client), rpc, calls };
}
const kindAsked = (calls: unknown[][] | undefined) => (calls ?? []).some((c) => c[0] === 'eq' && c[1] === 'kind');

const BUSINESS = { id: BIZ, name_ar: 'قاعة', name_en: '', city_id: 'c', district: '', serves: 'both', description: '', address: '', phone: null, lat: null,
  lng: null, closes_for_prayer: true, prayer_minutes: 30, max_days_ahead: 365, cancel_free_hours: 48, home_visits: false, home_fee: 0, home_radius_km: 10,
  group_bookings: false, venue_type: 'hall', amenities: [] };
const VISIT_ROW = { id: VISIT, section_id: MEN, name_ar: 'زيارة معاينة', name_en: 'Site visit', duration_min: 30, price: '0.00', same_gender_staff: false,
  home_visit: false };
const SECTIONS = [{ id: MEN, gender: 'male' }, { id: WOMEN, gender: 'female' }];

describe('live site visits for customers', () => {
  test("a venue's page lists its visits apart from its services (and from its price)", async () => {
    const f = fake({
      tables: { businesses: [{ ...BUSINESS, category_slug: 'venue' }], sections: SECTIONS, services: [VISIT_ROW], staff_public: [], staff_services: [] },
      kind: { data: [{ id: VISIT }], error: null },
    });
    const d = await f.b.getBusiness(BIZ);
    expect(d.services).toEqual([]);
    expect(d.minPrice).toBeNull();
    expect(d.siteVisits).toEqual([{ id: VISIT, sectionId: MEN, gender: 'male', nameAr: 'زيارة معاينة', nameEn: 'Site visit', durationMin: 30, price: 0,
      sameGenderStaff: false, homeVisit: false }]);
    expect(f.calls.services).toContainEqual(['eq', 'kind', 'site_visit']);
  });

  test('a database without visits (before 0043) leaves the venue page as it was: no visits', async () => {
    const f = fake({
      tables: { businesses: [{ ...BUSINESS, category_slug: 'venue' }], sections: SECTIONS, services: [], staff_public: [], staff_services: [] },
      kind: { data: null, error: NO_COLUMN },
    });
    const d = await f.b.getBusiness(BIZ);
    expect(d.siteVisits).toEqual([]);
    expect(d.services).toEqual([]);
  });

  test('any other business asks exactly what it did before: no visit read', async () => {
    const f = fake({
      tables: { businesses: [{ ...BUSINESS, category_slug: 'barber', serves: 'men' }], sections: [SECTIONS[0]],
        services: [{ ...VISIT_ROW, id: CUT, name_ar: 'قص', price: 40 }], staff_public: [], staff_services: [] },
      kind: { data: null, error: { code: 'XX000', message: 'should not be asked' } },
    });
    const d = await f.b.getBusiness(BIZ);
    expect(d.services.map((s) => s.id)).toEqual([CUT]);
    expect(d.siteVisits).toBeUndefined();
    expect(kindAsked(f.calls.services)).toBe(false);
  });

  test('my bookings and the business\'s bookings say which are visits; a row without the column is not one', () => {
    const mine = {
      id: 'k', business_id: BIZ, business_name_ar: 'قاعة', business_name_en: '', business_phone: null, district: '', cancel_free_hours: 48,
      service_name_ar: 'زيارة معاينة', service_name_en: 'Site visit', staff_name: 'سعد', starts_at: '2026-11-23T13:00:00+00:00',
      ends_at: '2026-11-23T13:30:00+00:00', price: '0.00', status: 'confirmed', for_self: true, person_name: 'نورة', late_cancel: false, notes: '',
      at_home: false, travel_fee: 0, home_address: null, home_lat: null, home_lng: null,
    } as MyBookingRow;
    expect(toMyBooking({ ...mine, site_visit: true } as MyBookingRow)).toMatchObject({ siteVisit: true, price: 0 });
    expect(toMyBooking(mine).siteVisit).toBe(false);
    const biz = {
      id: 'k', service_id: VISIT, service_name_ar: 'زيارة معاينة', service_name_en: 'Site visit', staff_id: SUP, staff_name: 'سعد', room_id: null,
      starts_at: '2026-11-23T13:00:00+00:00', ends_at: '2026-11-23T13:30:00+00:00', busy_until: '2026-11-23T13:30:00+00:00', status: 'confirmed',
      source: 'app', person_first_name: 'نورة', person_name: 'نورة', person_phone: null, person_gender: 'female', notes: '', price: 0,
      late_cancel: false, conflict: false,
    } as unknown as BizBookingRow;
    expect(toBizBooking({ ...biz, site_visit: true } as BizBookingRow).siteVisit).toBe(true);
    expect(toBizBooking(biz).siteVisit).toBe(false);
  });
});

describe('live site visits for the venue', () => {
  const VISITS = [
    { id: VISIT, section_id: MEN, duration_min: 45, active: true, staff_services: [{ staff_id: SUP }] },
    { id: VISIT_F, section_id: WOMEN, duration_min: 45, active: false, staff_services: [{ staff_id: SUP_F }] },
  ];

  test("the owner's settings: on while any section's visit is offered, its length, who receives visitors", async () => {
    const f = fake({ tables: { businesses: [{ category_slug: 'venue' }] }, kind: { data: VISITS, error: null } });
    expect(await f.b.biz.siteVisits(BIZ)).toEqual({ supported: true, on: true, minutes: 45, staffIds: [SUP, SUP_F].sort() });
    const off = fake({ tables: { businesses: [{ category_slug: 'venue' }] }, kind: { data: VISITS.map((v) => ({ ...v, active: false })), error: null } });
    expect(await off.b.biz.siteVisits(BIZ)).toMatchObject({ supported: true, on: false, minutes: 45 });
    const never = fake({ tables: { businesses: [{ category_slug: 'venue' }] }, kind: { data: [], error: null } });
    expect(await never.b.biz.siteVisits(BIZ)).toEqual({ supported: true, on: false, minutes: 30, staffIds: [] });
  });

  test('no visits to set: a business that is not a venue, or a database before 0043; any other failure is an error', async () => {
    const barber = fake({ tables: { businesses: [{ category_slug: 'barber' }] } });
    expect(await barber.b.biz.siteVisits(BIZ)).toEqual({ supported: false, on: false, minutes: 30, staffIds: [] });
    expect(kindAsked(barber.calls.services)).toBe(false);
    const before = fake({ tables: { businesses: [{ category_slug: 'venue' }] }, kind: { data: null, error: NO_COLUMN } });
    expect(await before.b.biz.siteVisits(BIZ)).toEqual({ supported: false, on: false, minutes: 30, staffIds: [] });
    const broken = fake({ tables: { businesses: [{ category_slug: 'venue' }] }, kind: { data: null, error: { code: '57014', message: 'timeout' } } });
    expect(await codeOf(broken.b.biz.siteVisits(BIZ))).toBe('unknown');
  });

  test('switching calls set_site_visits with every argument; its refusals arrive as their codes', async () => {
    const f = fake();
    await f.b.biz.setSiteVisits(BIZ, { on: true, minutes: 45, staffIds: [SUP, SUP_F] });
    expect(f.rpc).toHaveBeenLastCalledWith('set_site_visits', { p_business_id: BIZ, p_on: true, p_minutes: 45, p_staff_ids: [SUP, SUP_F] });
    await f.b.biz.setSiteVisits(BIZ, { on: false, minutes: 30, staffIds: [] });
    expect(f.rpc).toHaveBeenLastCalledWith('set_site_visits', { p_business_id: BIZ, p_on: false, p_minutes: 30, p_staff_ids: [] });
    const refused = fake({ rpc: () => ({ data: null, error: { message: 'APP:staff_required', code: 'P0001' } }) });
    expect(await codeOf(refused.b.biz.setSiteVisits(BIZ, { on: true, minutes: 30, staffIds: [] }))).toBe('staff_required');
    const missing = fake({ rpc: () => ({ data: null, error: { message: 'Could not find the function', code: 'PGRST202' } }) });
    expect(await codeOf(missing.b.biz.setSiteVisits(BIZ, { on: true, minutes: 30, staffIds: [SUP] }))).toBe('not_supported');
  });

  test("a venue's services list leaves its visits out (the staff editor and walk-ins never offer one)", async () => {
    const row = { id: VISIT, section_id: MEN, name_ar: 'زيارة معاينة', name_en: 'Site visit', duration_min: 30, buffer_min: 0, price: 0,
      same_gender_staff: false, through_prayer: false, needs_room: false, active: true, home_visit: false, staff_services: [{ staff_id: SUP }] };
    const f = fake({ tables: { businesses: [{ category_slug: 'venue' }], services: [row, { ...row, id: CUT, name_ar: 'تجربة' }] },
      kind: { data: [{ id: VISIT }], error: null } });
    expect((await f.b.biz.listServices(BIZ)).map((s) => s.id)).toEqual([CUT]);
    const before = fake({ tables: { businesses: [{ category_slug: 'venue' }], services: [{ ...row, id: CUT }] }, kind: { data: null, error: NO_COLUMN } });
    expect((await before.b.biz.listServices(BIZ)).map((s) => s.id)).toEqual([CUT]);
    const barber = fake({ tables: { businesses: [{ category_slug: 'barber' }], services: [{ ...row, id: CUT }] } });
    expect((await barber.b.biz.listServices(BIZ)).map((s) => s.id)).toEqual([CUT]);
    expect(kindAsked(barber.calls.services)).toBe(false);
  });
});
