import { riyadhDay } from '@/lib/dates';

import type { NewBusiness, ServiceInput } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const TEST_NOW = '2026-11-22T06:00:00Z';
const NOW = new Date(TEST_NOW);
const PHONE = '+966512345678';
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const CLINIC: NewBusiness = {
  nameAr: 'عيادة التجربة', nameEn: 'Trial Clinic', categorySlug: 'pet_clinic', cityId: SEED.ids.buraydah, serves: 'men',
  crNumber: '1010123456', district: 'الريان', address: '', phone: '', vetLicence: ' vet-٢٠٢٤/١١٨ ',
};
const BARBER: NewBusiness = { ...CLINIC, nameAr: 'صالون التجربة', categorySlug: 'barber', vetLicence: undefined };

async function signedIn(storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => NOW, storage });
  await backend.verifyCode(PHONE, '123456');
  await backend.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: TEST_NOW });
  return { backend, storage };
}
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
const week = () => {
  const start = new Date(`${riyadhDay(NOW)}T00:00:00+03:00`);
  return [new Date(start.getTime() - 86_400_000).toISOString(), new Date(start.getTime() + 2 * 86_400_000).toISOString()] as const;
};

describe('demo pet clinics for businesses', () => {
  test('a pet clinic registers with its licence (digits and spaces cleaned) and serves everyone; the licence is checked', async () => {
    const { backend } = await signedIn();
    expect(await code(backend.biz.registerBusiness({ ...CLINIC, vetLicence: '' }))).toBe('invalid_licence');
    expect(await code(backend.biz.registerBusiness({ ...CLINIC, vetLicence: 'رخصة' }))).toBe('invalid_licence');
    expect(await code(backend.biz.registerBusiness({ ...CLINIC, vetLicence: 'AB' }))).toBe('invalid_licence');
    expect(await code(backend.biz.registerBusiness({ ...BARBER, vetLicence: 'VET-1' }))).toBe('invalid');
    const id = await backend.biz.registerBusiness(CLINIC);
    const settings = await backend.biz.getSettings(id);
    expect(settings).toMatchObject({ categorySlug: 'pet_clinic', vetLicence: 'vet-2024/118', serves: 'both' });
    expect(settings.sections.map((s) => s.gender).sort()).toEqual(['female', 'male']);
    const barber = await backend.biz.registerBusiness(BARBER);
    expect((await backend.biz.getSettings(barber)).vetLicence).toBeNull();
  });

  test('the licence can change while waiting for approval; once approved it is locked', async () => {
    const { backend, storage } = await signedIn();
    const id = await backend.biz.registerBusiness(CLINIC);
    expect(await code(backend.biz.updateSettings(id, { vetLicence: 'VET-999' }))).toBe('forbidden'); // demo approves at once
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    raw.biz.businesses.find((b: { id: string }) => b.id === id).status = 'pending';
    await storage.setItem('demo-state', JSON.stringify(raw));
    const again = createDemoBackend({ now: () => NOW, storage });
    expect(await code(again.biz.updateSettings(id, { vetLicence: 'x' }))).toBe('invalid_licence');
    expect((await again.biz.updateSettings(id, { vetLicence: 'VET-999' })).vetLicence).toBe('VET-999');
  });

  test('size prices: pet clinics only, all three or none, 0 to 10,000 with two decimals; the price is the lowest', async () => {
    const { backend } = await signedIn();
    const id = await backend.biz.registerBusiness(CLINIC);
    const [checkup] = (await backend.biz.listServices(id)).filter((s) => s.sizePrices === null);
    const input: ServiceInput = { ...checkup, sizePrices: { small: 60, medium: 90.5, large: 150 } };
    expect(await backend.biz.saveService(id, input)).toMatchObject({ price: 60, sizePrices: { small: 60, medium: 90.5, large: 150 } });
    expect(await code(backend.biz.saveService(id, { ...input, sizePrices: { small: 60, medium: 90, large: 10_001 } }))).toBe('invalid');
    expect(await code(backend.biz.saveService(id, { ...input, sizePrices: { small: -1, medium: 90, large: 100 } }))).toBe('invalid');
    expect(await code(backend.biz.saveService(id, { ...input, sizePrices: { small: 60.123, medium: 90, large: 100 } }))).toBe('invalid');
    expect(await code(backend.biz.saveService(id, { ...input, sizePrices: { small: 60, medium: 90 } as never }))).toBe('invalid');
    // Cleared: the service keeps one price for every pet.
    expect(await backend.biz.saveService(id, { ...input, price: 70, sizePrices: null })).toMatchObject({ price: 70, sizePrices: null });
    // Left out: what is saved stays.
    await backend.biz.saveService(id, input);
    const leftOut: ServiceInput = { ...input, price: 999 };
    delete leftOut.sizePrices;
    expect((await backend.biz.saveService(id, leftOut)).sizePrices).toEqual({ small: 60, medium: 90.5, large: 150 });

    const barber = await backend.biz.registerBusiness(BARBER);
    const [cut] = await backend.biz.listServices(barber);
    expect(cut.sizePrices).toBeNull();
    expect(await code(backend.biz.saveService(barber, { ...cut, sizePrices: { small: 1, medium: 2, large: 3 } }))).toBe('invalid');
  });

  test("the sample clinic's bookings carry each pet's basics; history names the pet; the client is the owner", async () => {
    const { backend } = await signedIn();
    const id = await backend.biz.registerBusiness(CLINIC);
    const [from, to] = week();
    const bookings = await backend.biz.bookings(id, from, to);
    const pets = bookings.filter((b) => b.petId);
    expect(pets.length).toBeGreaterThanOrEqual(2);
    expect(pets.find((b) => b.personName === 'لولو')?.pet).toEqual({ species: 'cat', breed: 'شيرازي', size: 'small', sex: 'female', birthDate: '2023-03-10' });
    expect(pets.find((b) => b.personName === 'رعد')).toMatchObject({ price: 180, pet: { species: 'dog', size: 'large' } });
    expect(bookings.filter((b) => b.source === 'walk_in').every((b) => b.petId === null && b.pet === null)).toBe(true);

    const clients = await backend.biz.clients(id);
    const owner = clients.find((c) => c.phone === '+966500000201')!;
    expect(owner.name).toBe('عبدالله المطيري');
    const history = await backend.biz.clientHistory(id, owner.phone);
    expect(history.length).toBeGreaterThan(0);
    for (const h of history) expect(h).toMatchObject({ personName: 'لولو', pet: { species: 'cat' } });
  });

  test('the admin list carries the licence of a pet clinic, and none for other businesses', async () => {
    const { backend } = await signedIn();
    const id = await backend.biz.registerBusiness(CLINIC);
    const rows = await backend.admin.listBusinesses();
    expect(rows.find((b) => b.id === id)?.vetLicence).toBe('vet-2024/118');
    expect(rows.find((b) => b.id === SEED.ids.petClinic)?.vetLicence).toBe('VET-2025/041');
    expect(rows.find((b) => b.id === SEED.ids.barber)?.vetLicence).toBeNull();
  });
});

describe('demo staff at a pet clinic', () => {
  test('a clinic keeps the gender it gives a staff member; elsewhere the section decides; clinic services never ask for same-gender staff', async () => {
    const { backend } = await signedIn();
    const id = await backend.biz.registerBusiness(CLINIC);
    const { sections } = await backend.biz.getSettings(id);
    const men = sections.find((s) => s.gender === 'male')!.id;
    const vet = await backend.biz.saveStaff(id, { sectionId: men, name: 'د. ريم', title: '', phone: null, showPhoto: false, serviceIds: [], gender: 'female' });
    expect(vet.gender).toBe('female');
    expect((await backend.biz.saveStaff(id, { ...vet, gender: 'male' })).gender).toBe('male');
    const [service] = await backend.biz.listServices(id);
    expect((await backend.biz.saveService(id, { ...service, sameGenderStaff: true })).sameGenderStaff).toBe(false);

    const barber = await backend.biz.registerBusiness(BARBER);
    const barberSection = (await backend.biz.getSettings(barber)).sections[0].id;
    const cutter = await backend.biz.saveStaff(barber, { sectionId: barberSection, name: 'سعد', title: '', phone: null, showPhoto: false, serviceIds: [], gender: 'female' });
    expect(cutter.gender).toBe('male');
  });
});
