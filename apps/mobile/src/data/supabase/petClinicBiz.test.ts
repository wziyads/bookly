import { toAdminBusiness } from './admin';
import { toBizBooking } from './bizMappers';
import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

interface Call { table: string; op: string; values?: Record<string, unknown>; cols?: string; filters: [string, unknown][] }

/** A signed-in fake whose tables answer from `reply`; every call is recorded. */
function fake(reply: (c: Call) => { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const from = jest.fn((table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    const done = () => Promise.resolve(reply(call));
    Object.assign(chain, {
      select: (c: string) => { call.cols = c; return chain; },
      insert: (v: Record<string, unknown>) => { call.op = 'insert'; call.values = v; return chain; },
      update: (v: Record<string, unknown>) => { call.op = 'update'; call.values = v; return chain; },
      delete: () => { call.op = 'delete'; return chain; },
      eq: (k: string, v: unknown) => { call.filters.push([k, v]); return chain; },
      in: () => chain, order: () => chain,
      single: done, maybeSingle: done,
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => done().then(ok, bad),
    });
    return chain;
  });
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc: jest.fn(async () => ({ data: [], error: null })),
    from,
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client).biz, calls };
}

const SETTINGS = {
  id: 'b', name_ar: 'ع', name_en: '', description: '', district: '', address: '', phone: null, lat: null, lng: null, category_slug: 'barber',
  city_id: 'c', serves: 'men', cr_number: '1010123456', status: 'pending', hide_staff_photos: false, closes_for_prayer: true, prayer_minutes: 30,
  jumuah_minutes: 60, slot_interval_min: 15, min_notice_min: 30, max_days_ahead: 60, cancel_free_hours: 2, home_visits: false,
  home_radius_km: 10, home_fee: 0, home_travel_min: 30, group_bookings: false,
};
const SERVICE = {
  id: 'sv', section_id: 'sec', name_ar: 'تجميل', name_en: '', duration_min: 60, buffer_min: 0, price: '80.00', same_gender_staff: false,
  through_prayer: false, needs_room: false, active: true, home_visit: false, staff_services: [],
};
const NEW = { nameAr: 'عيادة', nameEn: '', cityId: 'c', serves: 'both' as const, crNumber: '1010123456', district: '', address: '', phone: '' };
const BOOKING = {
  id: 'k', service_id: 'sv', service_name_ar: 'تجميل', service_name_en: '', staff_id: 'm', staff_name: 'فهد', room_id: null,
  starts_at: '2026-11-22T09:00:00+00:00', ends_at: '2026-11-22T10:00:00+00:00', busy_until: '2026-11-22T10:00:00+00:00', status: 'confirmed',
  source: 'app', person_first_name: 'لولو', person_name: 'لولو', person_phone: '+966500000201', person_gender: null, notes: '', price: '80.00',
  late_cancel: false, conflict: false, at_home: false, travel_fee: '0',
};

describe('live pet clinics for businesses', () => {
  test('registering a pet clinic sends its licence; any other business sends exactly what it did before', async () => {
    const f = fake(() => ({ data: { id: 'new' }, error: null }));
    await f.b.registerBusiness({ ...NEW, categorySlug: 'pet_clinic', vetLicence: ' VET-1 ' });
    expect(f.calls[0].values).toMatchObject({ category_slug: 'pet_clinic', vet_licence: 'VET-1' });
    await f.b.registerBusiness({ ...NEW, categorySlug: 'barber', vetLicence: 'VET-1' });
    expect(f.calls[1].values).not.toHaveProperty('vet_licence');
  });

  test('settings read the licence for a pet clinic only; a change is sent as vet_licence', async () => {
    const reply = (category: string) => (c: Call) => {
      if (c.table === 'businesses' && c.cols === 'vet_licence') return { data: { vet_licence: 'VET-1' }, error: null };
      if (c.table === 'businesses' && c.op === 'update') return { data: [{ id: 'b' }], error: null };
      if (c.table === 'businesses') return { data: { ...SETTINGS, category_slug: category }, error: null };
      return { data: [], error: null };
    };
    const barber = fake(reply('barber'));
    expect((await barber.b.getSettings('b')).vetLicence).toBeNull();
    expect(barber.calls.filter((c) => c.table === 'businesses').every((c) => !c.cols?.includes('vet_licence'))).toBe(true);
    const clinic = fake(reply('pet_clinic'));
    expect((await clinic.b.getSettings('b')).vetLicence).toBe('VET-1');
    await clinic.b.updateSettings('b', { vetLicence: ' VET-2 ' });
    expect(clinic.calls.find((c) => c.op === 'update')?.values).toEqual({ vet_licence: 'VET-2' });
  });

  test('services read size prices for a pet clinic only; a save sends them only when given', async () => {
    const reply = (category: string) => (c: Call) => {
      if (c.table === 'businesses') return { data: { category_slug: category }, error: null };
      if (c.table === 'services' && c.cols === 'id, size_prices') return { data: [{ id: 'sv', size_prices: { small: 80, medium: 120, large: '180' } }], error: null };
      if (c.table === 'services' && c.op === 'insert') return { data: { id: 'sv' }, error: null };
      if (c.table === 'services' && c.op === 'update') return { data: [{ id: 'sv' }], error: null };
      if (c.table === 'services') return { data: [SERVICE], error: null };
      return { data: [], error: null };
    };
    const barber = fake(reply('barber'));
    expect((await barber.b.listServices('b'))[0].sizePrices).toBeNull();
    expect(barber.calls.some((c) => c.cols?.includes('size_prices'))).toBe(false);
    const input = { sectionId: 'sec', nameAr: 'تجميل', nameEn: '', durationMin: 60, bufferMin: 0, price: 80, sameGenderStaff: false, throughPrayer: false,
      needsRoom: false, staffIds: [] };
    await barber.b.saveService('b', { ...input, id: 'sv' });
    expect(barber.calls.find((c) => c.op === 'update')?.values).not.toHaveProperty('size_prices');
    // A service read back (size prices null) and saved again sends what it did before 0037.
    await barber.b.saveService('b', { ...input, id: 'sv', sizePrices: null });
    expect(barber.calls.filter((c) => c.op === 'update').at(-1)?.values).not.toHaveProperty('size_prices');

    const clinic = fake(reply('pet_clinic'));
    expect((await clinic.b.listServices('b'))[0].sizePrices).toEqual({ small: 80, medium: 120, large: 180 });
    await clinic.b.saveService('b', { ...input, id: 'sv', sizePrices: { small: 80, medium: 120, large: 180 } });
    expect(clinic.calls.find((c) => c.op === 'update')?.values).toMatchObject({ size_prices: { small: 80, medium: 120, large: 180 } });
    await clinic.b.saveService('b', { ...input, id: 'sv', sizePrices: null });
    expect(clinic.calls.filter((c) => c.op === 'update').at(-1)?.values).toMatchObject({ size_prices: null });
  });

  test('a clinic sends the gender it gives a staff member; any other business takes the section\'s, as before', async () => {
    const reply = (category: string) => (c: Call) => {
      if (c.table === 'businesses') return { data: { category_slug: category }, error: null };
      if (c.table === 'sections') return { data: { gender: 'male' }, error: null };
      if (c.table === 'staff' && c.op === 'insert') return { data: { id: 'm' }, error: null };
      if (c.table === 'staff' && c.op === 'update') return { data: [{ id: 'm' }], error: null };
      if (c.table === 'staff') return { data: [{ id: 'm', section_id: 'sec', name: 'ر', title: '', phone: null, gender: 'female', show_photo: false,
        photo_path: null, active: true, profile_id: null, staff_services: [] }], error: null };
      return { data: [], error: null };
    };
    const input = { sectionId: 'sec', name: 'ر', title: '', phone: null, showPhoto: false, serviceIds: [], gender: 'female' as const };
    const clinic = fake(reply('pet_clinic'));
    await clinic.b.saveStaff('b', input);
    expect(clinic.calls.find((c) => c.table === 'staff' && c.op === 'insert')?.values).toMatchObject({ gender: 'female' });
    await clinic.b.saveStaff('b', { ...input, id: 'm' });
    expect(clinic.calls.find((c) => c.table === 'staff' && c.op === 'update')?.values).toMatchObject({ gender: 'female' });
    const barber = fake(reply('barber'));
    await barber.b.saveStaff('b', input);
    expect(barber.calls.find((c) => c.table === 'staff' && c.op === 'insert')?.values).toMatchObject({ gender: 'male' });
    await barber.b.saveStaff('b', { ...input, id: 'm' });
    expect(barber.calls.find((c) => c.table === 'staff' && c.op === 'update')?.values).not.toHaveProperty('gender');
  });

  test("booking rows carry the pet's basics (owner and own staff), only its species in history, nothing before 0037", () => {
    expect(toBizBooking({ ...BOOKING, pet_id: 'p', pet_species: 'cat', pet_breed: 'شيرازي', pet_size: 'small', pet_sex: 'female', pet_birth_date: '2023-03-10' }))
      .toMatchObject({ petId: 'p', personGender: null, pet: { species: 'cat', breed: 'شيرازي', size: 'small', sex: 'female', birthDate: '2023-03-10' } });
    expect(toBizBooking({ ...BOOKING, pet_id: 'p', pet_species: 'dog' }).pet).toEqual({ species: 'dog', breed: null, size: null, sex: null, birthDate: null });
    // Another staff member's booking: the pet's id, not its details.
    expect(toBizBooking({ ...BOOKING, pet_id: 'p', pet_species: null })).toMatchObject({ petId: 'p', pet: null });
    expect(toBizBooking({ ...BOOKING, person_gender: 'male' })).toMatchObject({ petId: null, pet: null, personGender: 'male' });
  });

  test('admin rows carry the licence; null before 0037', () => {
    const row = {
      business_id: 'b', name_ar: 'ع', name_en: '', category_slug: 'pet_clinic', city_id: 'c', district: '', serves: 'both', status: 'pending',
      status_note: '', cr_number: '1010123456', phone: null, owner_name: 'م', owner_phone: null, services: 0, staff: 0, photos: 0, upcoming: 0,
      created_at: '2026-11-22T09:00:00+00:00',
    };
    expect(toAdminBusiness({ ...row, vet_licence: 'VET-1' }).vetLicence).toBe('VET-1');
    expect(toAdminBusiness(row).vetLicence).toBeNull();
  });
});
