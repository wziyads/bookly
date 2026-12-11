import type { Client } from './client';
import { toBusinessDetail, toMyBooking, toPet } from './mappers';
import { requestLog } from './requestLog';
import { createSupabaseBackend } from './supabaseBackend';

const UID = '00000000-0000-4000-8000-0000000000aa';
const PET = '00000000-0000-4000-8000-0000000000bb';
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };

/** One call to a table: what was asked, and the chain's terminal reply. */
interface Call { table: string; op: string; values?: unknown; cols?: string; filters: [string, unknown][] }

/** A signed-in fake whose tables answer from `reply`; storage calls are recorded. */
function fake(reply: (c: Call) => { data: unknown; error: unknown } = () => ({ data: [], error: null })) {
  const calls: Call[] = [];
  const storage = {
    upload: jest.fn(async () => ({ data: {}, error: null })),
    remove: jest.fn(async () => ({ data: [], error: null })),
    createSignedUrls: jest.fn(async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}`, error: null })), error: null })),
  };
  const buckets: string[] = [];
  const from = jest.fn((table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    const done = () => Promise.resolve(reply(call));
    Object.assign(chain, {
      select: (c: string) => { if (call.op === 'select') call.cols = c; else call.cols = c; return chain; },
      insert: (v: unknown) => { call.op = 'insert'; call.values = v; return chain; },
      update: (v: unknown) => { call.op = 'update'; call.values = v; return chain; },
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
      getSession: async () => ({ data: { session: { user: { id: UID } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc: jest.fn(async () => ({ data: 'booking-1', error: null })),
    from,
    storage: { from: jest.fn((bucket: string) => { buckets.push(bucket); return storage; }) },
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client), client, calls, storage, buckets };
}

const ROW = { id: PET, name: 'لولو', species: 'cat', breed: 'شيرازي', birth_date: '2023-03-10', sex: 'female', weight_kg: '4.20', size: 'small', photo_path: null };

describe('live pets', () => {
  test('a pet row maps to a Pet; unknown values fall back safely', () => {
    expect(toPet(ROW, null)).toEqual({
      id: PET, name: 'لولو', species: 'cat', breed: 'شيرازي', birthDate: '2023-03-10', sex: 'female', weightKg: 4.2, size: 'small', photoPath: null, photoUrl: null,
    });
    expect(toPet({ ...ROW, breed: null, birth_date: null, weight_kg: null, photo_path: `${UID}/${PET}.jpg` }, 'https://u'))
      .toMatchObject({ breed: '', birthDate: null, weightKg: null, photoPath: `${UID}/${PET}.jpg`, photoUrl: 'https://u' });
  });

  test('listed from the pets table, photos signed from the private pets bucket', async () => {
    const f = fake((c) => ({ data: [ROW, { ...ROW, id: 'p2', photo_path: `${UID}/p2.jpg` }], error: c.table === 'pets' ? null : 'x' }));
    const pets = await f.b.listPets();
    expect(f.calls[0]).toMatchObject({ table: 'pets', op: 'select' });
    expect(f.buckets).toEqual(['pets']);
    expect(f.storage.createSignedUrls).toHaveBeenCalledWith([`${UID}/p2.jpg`], 3600);
    expect(pets.map((p) => p.photoUrl)).toEqual([null, `https://signed/${UID}/p2.jpg`]);
  });

  test('a new pet is inserted (trimmed, empty breed as none); a changed one updated by id; the rules are checked first', async () => {
    const f = fake((c) => ({ data: c.op === 'insert' ? ROW : [ROW], error: null }));
    await f.b.savePet({ name: ' لولو ', species: 'cat', breed: ' ', size: 'small', weightKg: 4.2 });
    expect(f.calls[0]).toMatchObject({ table: 'pets', op: 'insert',
      values: { name: 'لولو', species: 'cat', breed: null, birth_date: null, sex: 'unknown', weight_kg: 4.2, size: 'small' } });
    await f.b.savePet({ id: PET, name: 'لولو', species: 'cat', size: 'medium' });
    expect(f.calls[1]).toMatchObject({ table: 'pets', op: 'update', filters: [['id', PET]] });
    expect(await codeOf(f.b.savePet({ name: '', species: 'cat', size: 'small' }))).toBe('name_required');
    expect(f.calls).toHaveLength(2);
  });

  test('the database refusals arrive as their own codes', async () => {
    for (const c of ['too_many_pets', 'invalid', 'name_required'] as const) {
      const f = fake(() => ({ data: null, error: { message: `APP:${c}` } }));
      expect(await codeOf(f.b.savePet({ name: 'لولو', species: 'cat', size: 'small' }))).toBe(c);
    }
    const f = fake(() => ({ data: null, error: { code: '23514', message: 'violates check constraint' } }));
    expect(await codeOf(f.b.savePet({ name: 'لولو', species: 'cat', size: 'small' }))).toBe('invalid');
  });

  test("a photo goes to <owner>/<pet>.jpg after the pet exists, then the row points at it; removing clears both", async () => {
    const f = fake(() => ({ data: [{ id: PET }], error: null }));
    global.fetch = jest.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) })) as unknown as typeof fetch;
    await f.b.uploadPetPhoto(PET, 'file:///lulu.jpg');
    expect(f.storage.upload).toHaveBeenCalledWith(`${UID}/${PET}.jpg`, expect.any(ArrayBuffer), { contentType: 'image/jpeg', upsert: true });
    expect(f.calls.at(-1)).toMatchObject({ table: 'pets', op: 'update', values: { photo_path: `${UID}/${PET}.jpg` }, filters: [['id', PET]] });
    await f.b.uploadPetPhoto(PET, null);
    expect(f.calls.at(-1)).toMatchObject({ table: 'pets', op: 'update', values: { photo_path: null } });
    expect(f.storage.remove).toHaveBeenCalledWith([`${UID}/${PET}.jpg`]);
  });

  test("deleting removes the row, then the photo; another person's or a missing pet is not_found", async () => {
    const f = fake(() => ({ data: [{ photo_path: `${UID}/${PET}.jpg` }], error: null }));
    await f.b.deletePet(PET);
    expect(f.calls[0]).toMatchObject({ table: 'pets', op: 'delete', filters: [['id', PET]] });
    expect(f.storage.remove).toHaveBeenCalledWith([`${UID}/${PET}.jpg`]);
    const none = fake(() => ({ data: [], error: null }));
    expect(await codeOf(none.b.deletePet(PET))).toBe('not_found');
  });

  test('a pet booking sends p_pet_id; any other booking does not mention it', async () => {
    const f = fake();
    await f.b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z' });
    expect((f.client.rpc as jest.Mock).mock.lastCall[1]).not.toHaveProperty('p_pet_id');
    await f.b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z', petId: PET });
    expect(f.client.rpc).toHaveBeenLastCalledWith('create_booking', expect.objectContaining({ p_service_id: 's', p_pet_id: PET }));
    expect((f.client.rpc as jest.Mock).mock.lastCall[1].p_person_name).toBeUndefined();
    for (const c of ['pet_required', 'not_your_pet'] as const) {
      (f.client.rpc as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: `APP:${c}` } });
      expect(await codeOf(f.b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z', petId: PET }))).toBe(c);
    }
  });
});

describe('live pet clinic reads', () => {
  const BIZ_ROW = {
    id: 'b', name_ar: 'ع', name_en: '', category_slug: 'barber', city_id: 'c', district: '', serves: 'both', description: '', address: '',
    phone: null, lat: null, lng: null, closes_for_prayer: false, prayer_minutes: 30, max_days_ahead: 30, cancel_free_hours: 2, home_visits: false,
    home_fee: 0, group_bookings: false,
  };
  const SERVICE = { id: 'sv', section_id: 'sec', name_ar: 'تجميل', name_en: '', duration_min: 60, price: '80.00', same_gender_staff: false, home_visit: false };
  const withBusiness = (row: Record<string, unknown>) => fake((c) => {
    if (c.table === 'businesses') return { data: row, error: null };
    if (c.table === 'sections') return { data: [{ id: 'sec', gender: 'male' }], error: null };
    if (c.table === 'services') return { data: [c.cols?.includes('size_prices') ? { id: 'sv', size_prices: { small: 80, medium: '120.50', large: 180 } } : SERVICE], error: null };
    return { data: [], error: null };
  });

  test('size prices are read for a pet clinic only, so other businesses ask exactly what they did before', async () => {
    const barber = withBusiness(BIZ_ROW);
    const plain = await barber.b.getBusiness('b');
    expect(plain.services[0].sizePrices ?? null).toBeNull();
    expect(barber.calls.filter((c) => c.table === 'services').every((c) => !c.cols?.includes('size_prices'))).toBe(true);

    const clinic = withBusiness({ ...BIZ_ROW, category_slug: 'pet_clinic' });
    const detail = await clinic.b.getBusiness('b');
    expect(detail.services[0]).toMatchObject({ price: 80, sizePrices: { small: 80, medium: 120.5, large: 180 } });
  });

  test('mappers: size prices need all three numbers; pet_id on my bookings (null before 0037)', () => {
    const parts = {
      business: { ...BIZ_ROW, serves: 'both' as const },
      sections: [{ id: 'sec', gender: 'male' as const }],
      services: [{ ...SERVICE, size_prices: { small: 1, medium: 2 } }, { ...SERVICE, id: 'sv2', size_prices: null }],
      staff: [], staffServices: [], shifts: [],
    };
    expect(toBusinessDetail(parts).services.map((s) => s.sizePrices ?? null)).toEqual([null, null]);
    const row = {
      id: 'k', business_id: 'b', business_name_ar: 'ع', business_name_en: '', business_phone: null, district: '', cancel_free_hours: 2,
      service_name_ar: 'ت', service_name_en: '', staff_name: '', starts_at: '2026-11-22T09:00:00+00:00', ends_at: '2026-11-22T10:00:00+00:00',
      price: '80.00', status: 'confirmed' as const, for_self: false, person_name: 'لولو', late_cancel: false, notes: '', at_home: false,
      travel_fee: 0, home_address: null, home_lat: null, home_lng: null,
    };
    expect(toMyBooking({ ...row, pet_id: PET }).petId).toBe(PET);
    expect(toMyBooking(row).petId).toBeNull();
  });
});

// Plan 60: every request the pet and pet-record methods make, in order and exactly as sent. The same on main, before
// these calls moved to the typed client.
describe('every pet request, exactly', () => {
  const COLS = 'id, name, species, breed, birth_date, sex, weight_kg, size, photo_path';
  const REC = '00000000-0000-4000-8000-0000000000cc';
  const photo = `u/${PET}.jpg`;

  test('listing, with and without a photo', async () => {
    const f = requestLog(() => [ROW, { ...ROW, id: 'p2', photo_path: 'u/p2.jpg' }]);
    await f.b.listPets();
    expect(f.log).toEqual([
      ['pets', 'select', COLS], ['pets', 'order', 'created_at'], ['pets', 'order', 'id'],
      ['storage', 'pets', 'createSignedUrls', ['u/p2.jpg'], 3600],
    ]);
    const none = requestLog(() => [ROW]);
    await none.b.listPets();
    expect(none.log).toEqual([['pets', 'select', COLS], ['pets', 'order', 'created_at'], ['pets', 'order', 'id']]);
  });

  test('saving a new pet and a changed one, with and without a photo', async () => {
    const f = requestLog(() => [ROW]);
    await f.b.savePet({ name: ' لولو ', species: 'cat', breed: ' ', size: 'small', weightKg: 4.2 });
    expect(f.log).toEqual([
      ['pets', 'insert', '{"name":"لولو","species":"cat","breed":null,"birth_date":null,"sex":"unknown","weight_kg":4.2,"size":"small"}'],
      ['pets', 'select', COLS], ['pets', 'single'],
    ]);
    const g = requestLog(() => [{ ...ROW, photo_path: photo }]);
    await g.b.savePet({ id: PET, name: 'لولو', species: 'dog', breed: 'سلوقي', birthDate: '2023-03-10', sex: 'female', weightKg: 20, size: 'large' });
    expect(g.log).toEqual([
      ['pets', 'update', '{"name":"لولو","species":"dog","breed":"سلوقي","birth_date":"2023-03-10","sex":"female","weight_kg":20,"size":"large"}'],
      ['pets', 'eq', 'id', PET], ['pets', 'select', COLS],
      ['storage', 'pets', 'createSignedUrls', [photo], 3600],
    ]);
  });

  test('deleting, with and without a photo', async () => {
    const f = requestLog(() => [{ photo_path: photo }]);
    await f.b.deletePet(PET);
    expect(f.log).toEqual([['pets', 'delete'], ['pets', 'eq', 'id', PET], ['pets', 'select', 'photo_path'], ['storage', 'pets', 'remove', [photo]]]);
    const g = requestLog(() => [{ photo_path: null }]);
    await g.b.deletePet(PET);
    expect(g.log).toEqual([['pets', 'delete'], ['pets', 'eq', 'id', PET], ['pets', 'select', 'photo_path']]);
  });

  test('setting and removing a photo', async () => {
    const f = requestLog(() => [{ id: PET }]);
    global.fetch = jest.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) })) as unknown as typeof fetch;
    await f.b.uploadPetPhoto(PET, 'file:///lulu.jpg');
    await f.b.uploadPetPhoto(PET, null);
    expect(f.log).toEqual([
      ['storage', 'pets', 'upload', photo, expect.any(ArrayBuffer), { contentType: 'image/jpeg', upsert: true }],
      ['pets', 'update', `{"photo_path":"${photo}"}`], ['pets', 'eq', 'id', PET], ['pets', 'select', 'id'],
      ['pets', 'update', '{"photo_path":null}'], ['pets', 'eq', 'id', PET], ['pets', 'select', 'id'],
      ['storage', 'pets', 'remove', [photo]],
    ]);
  });

  test('a booking with and without a pet', async () => {
    const f = requestLog(undefined, () => 'booking-1');
    await f.b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z' });
    await f.b.createBooking({ serviceId: 's', start: '2026-11-23T10:00:00.000Z', staffId: 'st', notes: 'هادئ', petId: PET });
    await f.b.createBooking({
      serviceId: 's', start: '2026-11-23T10:00:00.000Z', guest: { name: 'سارة', gender: 'female', phone: '+966500000000' },
      home: { lat: 24.7, lng: 46.6, address: ' حي النخيل ' },
    });
    expect(f.log).toEqual([
      ['rpc', 'create_booking', '{"p_service_id":"s","p_start":"2026-11-23T10:00:00.000Z","p_notes":""}'],
      ['rpc', 'create_booking', `{"p_service_id":"s","p_start":"2026-11-23T10:00:00.000Z","p_staff_id":"st","p_notes":"هادئ","p_pet_id":"${PET}"}`],
      ['rpc', 'create_booking', '{"p_service_id":"s","p_start":"2026-11-23T10:00:00.000Z","p_person_name":"سارة","p_person_phone":"+966500000000",'
        + '"p_person_gender":"female","p_notes":"","p_at_home":true,"p_home_lat":24.7,"p_home_lng":46.6,"p_home_address":"حي النخيل"}'],
    ]);
  });

  test("a pet's records: listing, saving a new one and a changed one, deleting", async () => {
    const f = requestLog(undefined, (fn) => (fn === 'my_pet_records' ? [] : REC));
    await f.b.petRecords(PET);
    await f.b.savePetRecord(PET, { kind: 'vaccine', name: ' داء الكلب ', givenOn: '2026-01-26' });
    await f.b.savePetRecord(PET, { id: REC, kind: 'checkup', name: 'فحص', givenOn: '2026-01-26', nextDue: '2026-07-26', note: ' x ' });
    await f.b.deletePetRecord(REC);
    expect(f.log).toEqual([
      ['rpc', 'my_pet_records', `{"p_pet_id":"${PET}"}`],
      ['rpc', 'save_pet_record', `{"p_pet_id":"${PET}","p_kind":"vaccine","p_name":"داء الكلب","p_given_on":"2026-01-26","p_next_due":null,"p_note":"","p_id":null}`],
      ['rpc', 'save_pet_record', `{"p_pet_id":"${PET}","p_kind":"checkup","p_name":"فحص","p_given_on":"2026-01-26","p_next_due":"2026-07-26","p_note":"x","p_id":"${REC}"}`],
      ['rpc', 'delete_pet_record', `{"p_id":"${REC}"}`],
    ]);
  });
});
