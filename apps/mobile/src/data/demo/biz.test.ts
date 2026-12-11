import { riyadhDay } from '@/lib/dates';

import { bizContract } from '../biz.contract';
import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const TEST_NOW = '2026-11-22T06:00:00Z';
const NOW = new Date(TEST_NOW);
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const PHONE = '+966512345678';
const BARBER: NewBusiness = {
  nameAr: 'صالون التجربة', nameEn: 'Trial Salon', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men',
  crNumber: '1010123456', district: 'الصفراء', address: '', phone: '',
};

async function owner(storage = memoryStorage(), input: NewBusiness = BARBER) {
  const backend = createDemoBackend({ now: () => NOW, storage });
  await backend.verifyCode(PHONE, '123456');
  await backend.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: TEST_NOW });
  const businessId = await backend.biz.registerBusiness(input);
  return { backend, businessId, storage };
}

async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}

const dayRange = () => {
  const start = new Date(`${riyadhDay(NOW)}T00:00:00+03:00`);
  return [start.toISOString(), new Date(start.getTime() + 86_400_000).toISOString()] as const;
};

bizContract('demo', async () => {
  const { backend, businessId } = await owner();
  return { backend, businessId, signOut: () => backend.signOut() };
}, { groups: true, pets: true, records: true, venues: true, visits: true, closing: true });

describe('demo business backend', () => {
  test('a registered business is approved and comes with sample data for today', async () => {
    const { backend, businessId } = await owner();
    const settings = await backend.biz.getSettings(businessId);
    expect(settings).toMatchObject({ status: 'approved', nameAr: 'صالون التجربة', serves: 'men' });
    expect(settings.sections).toHaveLength(1);
    expect((await backend.biz.listServices(businessId)).map((s) => s.nameEn))
      .toEqual(['Haircut', 'Beard trim', 'Haircut and beard', 'Kids haircut']);
    expect(await backend.biz.listStaff(businessId)).toHaveLength(2);
    const today = await backend.biz.bookings(businessId, ...dayRange());
    expect(today).toHaveLength(4);
    expect(today.map((b) => b.status).sort()).toEqual(['completed', 'confirmed', 'confirmed', 'confirmed']);
    expect(today.filter((b) => b.source === 'walk_in')).toHaveLength(1);
    expect(today.some((b) => b.conflict)).toBe(false);
  });

  test('the client list groups the sample bookings by phone', async () => {
    const { backend, businessId } = await owner();
    const clients = await backend.biz.clients(businessId);
    expect(clients).toHaveLength(2);
    expect(clients[0]).toMatchObject({ visits: 1, upcoming: 1, noShows: 0 });
    expect(clients[1]).toMatchObject({ visits: 0, upcoming: 1, lastVisit: null });
  });

  test('a client\'s history and the client list leave out group guests, as the database does', async () => {
    const { businessId, storage } = await owner();
    // Demo business mode makes no groups: a group of two (the booker and a guest, both under her number) is stored directly.
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const sample = raw.biz.bookings.find((k: { businessId: string; status: string; source: string }) =>
      k.businessId === businessId && k.status === 'confirmed' && k.source === 'app');
    const phone = '+966500000301';
    const at = (h: number) => new Date(Date.parse(sample.start) + h * 86_400_000).toISOString();
    raw.biz.bookings.push(
      { ...sample, id: 'g-self', personName: 'هند', personPhone: phone, groupId: 'g1', forSelf: true, start: at(2), end: at(2.01), busyUntil: at(2.01) },
      { ...sample, id: 'g-guest', personName: 'لمى', personPhone: phone, groupId: 'g1', forSelf: false, start: at(3), end: at(3.01), busyUntil: at(3.01) },
    );
    await storage.setItem('demo-state', JSON.stringify(raw));
    const again = createDemoBackend({ now: () => NOW, storage });
    const history = await again.biz.clientHistory(businessId, phone);
    expect(history.map((k) => k.id)).toEqual(['g-self']);
    expect(history.map((k) => k.personName)).not.toContain('لمى');
    const client = (await again.biz.clients(businessId)).find((c) => c.phone === phone);
    expect(client).toMatchObject({ name: 'هند', upcoming: 1 });
  });

  test('CR numbers accept Arabic digits and spaces; anything else is bad_cr', async () => {
    const { backend } = await owner();
    expect(typeof await backend.biz.registerBusiness({ ...BARBER, crNumber: '١٠١٠ ١٢٣ ٤٥٦' })).toBe('string');
    expect(await code(backend.biz.registerBusiness({ ...BARBER, crNumber: '123' }))).toBe('bad_cr');
    expect(await code(backend.biz.registerBusiness({ ...BARBER, nameAr: '  ' }))).toBe('name_required');
    expect(await code(backend.biz.registerBusiness({ ...BARBER, phone: '12' }))).toBe('invalid_phone');
  });

  test('a spa with both sections gets one service and one staff member per section, same-gender staff on', async () => {
    const { backend, businessId } = await owner(memoryStorage(), { ...BARBER, categorySlug: 'spa', serves: 'both' });
    const services = await backend.biz.listServices(businessId);
    expect(services).toHaveLength(2);
    expect(services.every((s) => s.sameGenderStaff)).toBe(true);
    const staff = await backend.biz.listStaff(businessId);
    expect(staff.map((s) => s.gender).sort()).toEqual(['female', 'male']);
  });

  test('state survives a new backend over the same storage; signing out clears business data', async () => {
    const { backend, businessId, storage } = await owner();
    const again = createDemoBackend({ now: () => NOW, storage });
    expect((await again.biz.myBusinesses()).map((b) => b.id)).toEqual([businessId]);
    await backend.signOut();
    const third = createDemoBackend({ now: () => NOW, storage });
    await third.verifyCode(PHONE, '123456');
    expect(await third.biz.myBusinesses()).toEqual([]);
  });

  test('walk-ins follow the database rules', async () => {
    const { backend, businessId } = await owner();
    const [service] = await backend.biz.listServices(businessId);
    const [staff] = await backend.biz.listStaff(businessId);
    const start = '2026-11-22T14:00:00Z';
    await backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start, name: 'A', phone: '٠٥٥١٢٣٤٥٦٧' });
    expect(await code(backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start }))).toBe('staff_busy');
    expect(await code(backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start: '2026-11-22T16:00:00Z', phone: '1' })))
      .toBe('invalid_phone');
    expect(await code(backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start: '2026-11-22T16:00:00Z', name: 'x'.repeat(81) })))
      .toBe('too_long');
  });

  test('status changes: business cancel, too early, and the 7-day correction', async () => {
    const { backend, businessId } = await owner();
    const today = await backend.biz.bookings(businessId, ...dayRange());
    const done = today.find((b) => b.status === 'completed')!;
    const upcoming = today.find((b) => b.status === 'confirmed' && b.source === 'app' && Date.parse(b.start) > NOW.getTime())!;
    expect(await code(backend.biz.setStatus(upcoming.id, 'completed'))).toBe('too_early');
    await backend.biz.setStatus(done.id, 'no_show');
    await backend.biz.setStatus(done.id, 'completed');
    expect(await code(backend.biz.setStatus(done.id, 'cancelled_by_business'))).toBe('invalid_transition');
    await backend.biz.setStatus(upcoming.id, 'cancelled_by_business');
    expect(await code(backend.biz.setStatus(upcoming.id, 'cancelled_by_business'))).toBe('invalid_transition');
  });

  test('time off over a booking marks it as needing attention', async () => {
    const { backend, businessId } = await owner();
    const today = await backend.biz.bookings(businessId, ...dayRange());
    const upcoming = today.find((b) => b.status === 'confirmed' && b.source === 'app')!;
    await backend.biz.addTimeOff(businessId, { staffId: upcoming.staffId, startsAt: upcoming.start, endsAt: upcoming.end, reason: '' });
    const after = (await backend.biz.bookings(businessId, ...dayRange())).find((b) => b.id === upcoming.id)!;
    expect(after.conflict).toBe(true);
  });

  test('links are saved all or nothing: a foreign id is invalid and the old links stay (as set_service_staff / set_staff_services)', async () => {
    const { backend, businessId } = await owner();
    const [service] = await backend.biz.listServices(businessId);
    const [staff] = await backend.biz.listStaff(businessId);
    const before = { staff: (await backend.biz.listStaff(businessId)).map((m) => m.serviceIds), service: service.staffIds };
    expect(await code(backend.biz.saveService(businessId, { ...service, staffIds: [...service.staffIds, 'nobody'] }))).toBe('invalid');
    expect(await code(backend.biz.saveStaff(businessId, { ...staff, serviceIds: [...staff.serviceIds, 'nothing'] }))).toBe('invalid');
    expect((await backend.biz.listServices(businessId)).find((s) => s.id === service.id)?.staffIds).toEqual(before.service);
    expect((await backend.biz.listStaff(businessId)).map((m) => m.serviceIds)).toEqual(before.staff);
    // a new service with a foreign id adds no row
    const count = (await backend.biz.listServices(businessId)).length;
    expect(await code(backend.biz.saveService(businessId, { ...service, id: undefined, staffIds: ['nobody'] }))).toBe('invalid');
    expect((await backend.biz.listServices(businessId)).length).toBe(count);
  });

  test('a staff member with the user\'s own phone shows as an invite; accepting links the row', async () => {
    const { backend, businessId } = await owner();
    const [staff] = await backend.biz.listStaff(businessId);
    await backend.biz.saveStaff(businessId, { ...staff, phone: '0512345678' });
    const invites = await backend.biz.myInvites();
    expect(invites.map((i) => i.staffId)).toEqual([staff.id]);
    await backend.biz.answerInvite(staff.id, true);
    expect(await backend.biz.myInvites()).toEqual([]);
    expect((await backend.biz.listStaff(businessId)).find((s) => s.id === staff.id)?.linked).toBe(true);
    await backend.biz.setMyPhotoVisible(staff.id, true);
    expect((await backend.biz.listStaff(businessId)).find((s) => s.id === staff.id)?.showPhoto).toBe(true);
  });

  test('the owner may hide a photo another linked person made public, but not show it again', async () => {
    const { businessId, storage } = await owner();
    // demo has one user, so link the row to someone else directly in the stored state
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const row = raw.biz.staff[0];
    // nosemgrep: insecure-object-assign -- test-only change to stored demo state
    Object.assign(row, { profileId: '00000000-0000-4000-8000-0000000000ee', showPhoto: true });
    await storage.setItem('demo-state', JSON.stringify(raw));
    const backend = createDemoBackend({ now: () => NOW, storage });
    const staff = (await backend.biz.listStaff(businessId)).find((s) => s.id === row.id)!;
    await backend.biz.saveStaff(businessId, { ...staff, showPhoto: false });
    expect(await code(backend.biz.saveStaff(businessId, { ...staff, showPhoto: true }))).toBe('photo_consent');
  });
});

describe('demo photos', () => {
  test('up to six business photos, then too_many_photos; delete frees a place', async () => {
    const { backend, businessId } = await owner();
    for (let i = 1; i <= 6; i++) await backend.biz.addPhoto(businessId, `file:///p${i}.jpg`);
    expect(await code(backend.biz.addPhoto(businessId, 'file:///p7.jpg'))).toBe('too_many_photos');
    const photos = await backend.biz.listPhotos(businessId);
    expect(photos.map((p) => p.path)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `file:///p${i}.jpg`));
    await backend.biz.deletePhoto(photos[0].id);
    expect(await backend.biz.listPhotos(businessId)).toHaveLength(5);
  });

  test('a staff photo is set and removed by the owner; photo urls are the stored paths in demo', async () => {
    const { backend, businessId } = await owner();
    const [m] = await backend.biz.listStaff(businessId);
    await backend.biz.setStaffPhoto(m.id, 'file:///face.jpg');
    expect((await backend.biz.listStaff(businessId))[0].photoPath).toBe('file:///face.jpg');
    expect(await backend.photoUrls(['file:///face.jpg'])).toEqual({ 'file:///face.jpg': 'file:///face.jpg' });
    await backend.biz.setStaffPhoto(m.id, null);
    expect((await backend.biz.listStaff(businessId))[0].photoPath).toBeNull();
  });

  test('seed businesses have no photos', async () => {
    const { backend } = await owner();
    expect((await backend.getBusiness(SEED.ids.barber)).photos).toEqual([]);
  });
});

test('a walk-in on a size-priced service records the size price', async () => {
  const { backend, businessId } = await owner(memoryStorage(), { ...BARBER, categorySlug: 'pet_clinic', serves: 'both', vetLicence: 'VET-1' });
  const service = (await backend.biz.listServices(businessId)).find((s) => s.sizePrices)!;
  const staff = (await backend.biz.listStaff(businessId)).find((m) => m.serviceIds.includes(service.id))!;
  const id = await backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start: '2026-11-23T10:00:00Z', size: 'large' });
  const rows = await backend.biz.bookings(businessId, '2026-11-22T21:00:00.000Z', '2026-11-24T21:00:00.000Z');
  expect(rows.find((b) => b.id === id)!.price).toBe(180);
});

// Plan 59 (0071): a demo saved before the English job title has none on its team members: they read as '' (the Arabic shows).
test('team members saved before the English job title read back with an empty one, not undefined', async () => {
  const { backend, businessId, storage } = await owner();
  expect((await backend.biz.listStaff(businessId)).length).toBeGreaterThan(0);
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  for (const m of raw.biz.staff) delete m.titleEn;
  await storage.setItem('demo-state', JSON.stringify(raw));
  const old = createDemoBackend({ now: () => NOW, storage });
  for (const m of await old.biz.listStaff(businessId)) expect(m.titleEn).toBe('');
});
