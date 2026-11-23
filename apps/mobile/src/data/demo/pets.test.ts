import type { PetInput } from '../types';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 in Riyadh
const DAY = '2026-11-22';
const PHONE = '+966512345678';
const I = SEED.ids;

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function customer(profile: { fullName: string; gender: 'male' | 'female' | null } = { fullName: 'Test', gender: 'male' }) {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await b.verifyCode(PHONE, '123456');
  await b.updateProfile(profile);
  return b;
}
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
const CAT: PetInput = { name: 'مشمش', species: 'cat', size: 'small' };

describe('demo pets', () => {
  test('the demo customer starts with two pets; a pet is added, changed and deleted', async () => {
    const b = await customer();
    const seeded = await b.listPets();
    expect(seeded.map((p) => p.name)).toEqual(['لولو', 'رعد']);
    expect(seeded.map((p) => p.size)).toEqual(['small', 'large']);

    const added = await b.savePet({ ...CAT, name: '  مشمش  ', breed: ' ', birthDate: '2024-01-01', sex: 'male', weightKg: 3.25 });
    expect(added).toMatchObject({ name: 'مشمش', breed: '', birthDate: '2024-01-01', sex: 'male', weightKg: 3.25, size: 'small', photoPath: null, photoUrl: null });
    expect((await b.listPets()).map((p) => p.id)).toContain(added.id);

    const changed = await b.savePet({ id: added.id, name: 'مشمش', species: 'cat', size: 'medium' });
    expect(changed).toMatchObject({ id: added.id, size: 'medium', sex: 'unknown', birthDate: null, weightKg: null });

    await b.deletePet(added.id);
    expect((await b.listPets()).map((p) => p.id)).not.toContain(added.id);
    expect(await code(b.deletePet(added.id))).toBe('not_found');
  });

  test('pets need sign-in', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect(await code(b.listPets())).toBe('auth_required');
    expect(await code(b.savePet(CAT))).toBe('auth_required');
  });

  test('the rules: a name, at most 40 characters, the lists, the weight range, no birth date in the future, 20 pets', async () => {
    const b = await customer();
    expect(await code(b.savePet({ ...CAT, name: '   ' }))).toBe('name_required');
    expect(await code(b.savePet({ ...CAT, name: 'ا'.repeat(41) }))).toBe('too_long');
    expect(await code(b.savePet({ ...CAT, breed: 'ب'.repeat(41) }))).toBe('too_long');
    expect(await code(b.savePet({ ...CAT, species: 'fish' as PetInput['species'] }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, size: 'huge' as PetInput['size'] }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, weightKg: 0.01 }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, weightKg: 151 }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, birthDate: '2026-11-23' }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, birthDate: '2026-02-30' }))).toBe('invalid');
    expect(await code(b.savePet({ ...CAT, birthDate: DAY }))).toBe('resolved');
    for (let i = (await b.listPets()).length; i < 20; i++) await b.savePet({ ...CAT, name: `قط ${i}` });
    expect(await code(b.savePet(CAT))).toBe('too_many_pets');
  });

  test('a photo is set from a local image and removed', async () => {
    const b = await customer();
    const [pet] = await b.listPets();
    await b.uploadPetPhoto(pet.id, 'file:///lulu.jpg');
    expect((await b.listPets())[0]).toMatchObject({ photoPath: 'file:///lulu.jpg', photoUrl: 'file:///lulu.jpg' });
    await b.uploadPetPhoto(pet.id, null);
    expect((await b.listPets())[0]).toMatchObject({ photoPath: null, photoUrl: null });
    expect(await code(b.uploadPetPhoto('32000000-0000-4000-8000-999999999999', 'file:///x.jpg'))).toBe('not_found');
  });

  test('deleting the account deletes the pets', async () => {
    const b = await customer();
    await b.deleteAccount();
    await b.verifyCode(PHONE, '123456');
    expect(await b.listPets()).toEqual([]);
  });
});

describe('demo pet clinic', () => {
  test('a pet clinic in Buraydah with a check-up and a grooming service priced by size', async () => {
    const b = await customer();
    const clinic = await b.getBusiness(I.petClinic);
    expect(clinic).toMatchObject({ categorySlug: 'pet_clinic', cityId: I.buraydah, serves: 'both', minPrice: 80 });
    expect(clinic.services.find((s) => s.id === I.petCheckup)?.sizePrices ?? null).toBeNull();
    expect(clinic.services.find((s) => s.id === I.petGrooming)).toMatchObject({ price: 80, sizePrices: { small: 80, medium: 120, large: 180 } });
    expect((await b.listCategories()).map((c) => c.slug)).toContain('pet_clinic');
    expect((await b.searchBusinesses({ category: 'pet_clinic' })).map((x) => x.id)).toEqual([I.petClinic]);
  });

  test("the booker's gender plays no part at a pet clinic", async () => {
    const b = await customer({ fullName: 'Test', gender: null });
    const forMen = await b.slotsOnDate({ serviceId: I.petGrooming, day: DAY, gender: 'male' });
    const forWomen = await b.slotsOnDate({ serviceId: I.petGrooming, day: DAY, gender: 'female' });
    expect(forMen.length).toBeGreaterThan(0);
    expect(forWomen).toEqual(forMen);
    expect(Object.keys(await b.nextFreeSlots([I.petClinic], 'female'))).toEqual([I.petClinic]);
    expect((await b.searchBusinesses({ gender: 'female', day: DAY })).map((x) => x.id)).toContain(I.petClinic);
    // No gender on the profile: a pet is still booked.
    const [lulu] = await b.listPets();
    expect(await code(b.createBooking({ serviceId: I.petGrooming, start: forMen[0].start, petId: lulu.id }))).toBe('resolved');
  });

  test("a pet booking: the pet is required there, refused elsewhere, the booker's own, priced by its size", async () => {
    const b = await customer();
    const [lulu, raad] = await b.listPets();
    const [first, , third] = await b.slotsOnDate({ serviceId: I.petGrooming, day: DAY, gender: 'male' });
    expect(await code(b.createBooking({ serviceId: I.petGrooming, start: first.start }))).toBe('pet_required');
    expect(await code(b.createBooking({ serviceId: I.petGrooming, start: first.start, petId: '32000000-0000-4000-8000-999999999999' })))
      .toBe('not_your_pet');
    const barberStart = (await b.slotsOnDate({ serviceId: I.barberHaircut, day: DAY, gender: 'male' }))[0].start;
    expect(await code(b.createBooking({ serviceId: I.barberHaircut, start: barberStart, petId: lulu.id }))).toBe('invalid');

    const small = await b.createBooking({ serviceId: I.petGrooming, start: first.start, petId: lulu.id });
    // The same pet cannot be in two places; another pet can be at the same time.
    expect(await code(b.createBooking({ serviceId: I.petCheckup, start: first.start, petId: lulu.id }))).toBe('person_busy');
    const large = await b.createBooking({ serviceId: I.petGrooming, start: first.start, petId: raad.id });
    const checkup = await b.createBooking({ serviceId: I.petCheckup, start: third.start, petId: lulu.id });

    const mine = await b.myBookings(true);
    const of = (id: string) => mine.find((x) => x.id === id)!;
    expect(of(small)).toMatchObject({ price: 80, petId: lulu.id, personName: 'لولو', forSelf: false });
    expect(of(large)).toMatchObject({ price: 180, petId: raad.id, personName: 'رعد', forSelf: false });
    expect(of(checkup)).toMatchObject({ price: 120, petId: lulu.id });
    expect(mine.filter((x) => x.businessId === I.barber).every((x) => x.petId === null)).toBe(true);
  });
});
