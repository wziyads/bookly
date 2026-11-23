import { addDays } from '@/lib/dates';

import type { NewBusiness } from '../bizTypes';
import type { PetRecordInput } from '../types';
import { createDemoBackend } from './demoBackend';
import { DEMO_PETS, SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 in Riyadh
const DAY = '2026-11-22';
const PHONE = '+966512345678';
const LULU = DEMO_PETS[0].id;
const RAAD = DEMO_PETS[1].id;
const UNKNOWN = '32000000-0000-4000-8000-000000000999';
const CLINIC: NewBusiness = {
  nameAr: 'عيادة التجربة', nameEn: 'Trial Clinic', categorySlug: 'pet_clinic', cityId: SEED.ids.buraydah, serves: 'both',
  crNumber: '1010123456', district: 'الريان', address: '', phone: '', vetLicence: 'VET-2024/118',
};

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function customer() {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await b.verifyCode(PHONE, '123456');
  await b.updateProfile({ fullName: 'Test', gender: 'male' });
  return b;
}
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
const VACCINE: PetRecordInput = { kind: 'vaccine', name: 'داء الكلب', givenOn: DAY };

describe('demo pet records for the owner', () => {
  test("the demo pets start with records, newest first: a clinic's carries its name, the owner's is marked and editable", async () => {
    const b = await customer();
    const lulu = await b.petRecords(LULU);
    expect(lulu.map((r) => r.name)).toEqual(['فحص عام', 'اللقاح الرباعي']);
    expect(lulu[0]).toMatchObject({
      petId: LULU, kind: 'checkup', givenOn: addDays(DAY, -200), nextDue: null, addedByOwner: true, businessId: null,
      clinicNameAr: null, clinicNameEn: null, editable: true,
    });
    expect(lulu[1]).toMatchObject({
      kind: 'vaccine', givenOn: addDays(DAY, -355), nextDue: addDays(DAY, 10), addedByOwner: false, businessId: SEED.ids.petClinic,
      clinicNameAr: 'عيادة رفيق البيطرية', clinicNameEn: 'Rafiq Vet Clinic', editable: false,
    });
    expect((await b.petRecords(RAAD)).map((r) => [r.kind, r.name, r.nextDue, r.addedByOwner])).toEqual([['vaccine', 'داء الكلب', addDays(DAY, 65), true]]);
  });

  test("an owner's record is added, corrected and deleted; a clinic's can be deleted, not corrected", async () => {
    const b = await customer();
    const id = await b.savePetRecord(RAAD, { kind: 'treatment', name: '  مضاد الطفيليات ', givenOn: addDays(DAY, -30), nextDue: addDays(DAY, 60), note: ' قرص واحد ' });
    const [added] = await b.petRecords(RAAD);
    expect(added).toMatchObject({ id, kind: 'treatment', name: 'مضاد الطفيليات', note: 'قرص واحد', nextDue: addDays(DAY, 60), addedByOwner: true, editable: true });
    expect(await b.savePetRecord(RAAD, { id, kind: 'treatment', name: 'مضاد الطفيليات', givenOn: addDays(DAY, -30) })).toBe(id);
    expect((await b.petRecords(RAAD)).find((r) => r.id === id)).toMatchObject({ nextDue: null, note: '' });
    await b.deletePetRecord(id);
    expect((await b.petRecords(RAAD)).some((r) => r.id === id)).toBe(false);
    expect(await code(b.deletePetRecord(id))).toBe('not_found');

    const clinic = (await b.petRecords(LULU)).find((r) => !r.addedByOwner)!;
    expect(await code(b.savePetRecord(LULU, { id: clinic.id, kind: 'vaccine', name: 'x', givenOn: clinic.givenOn }))).toBe('forbidden');
    expect(await code(b.savePetRecord(RAAD, { id: clinic.id, kind: 'vaccine', name: 'x', givenOn: clinic.givenOn }))).toBe('not_found');
    await b.deletePetRecord(clinic.id);
    expect((await b.petRecords(LULU)).map((r) => r.addedByOwner)).toEqual([true]);
  });

  test('the rules: a known kind, a name of at most 80, a note of at most 300, a day not after today, a next due after it', async () => {
    const b = await customer();
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, kind: 'surgery' as PetRecordInput['kind'] }))).toBe('invalid');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, name: '  ' }))).toBe('name_required');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, name: 'ا'.repeat(81) }))).toBe('too_long');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, note: 'ب'.repeat(301) }))).toBe('too_long');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, givenOn: addDays(DAY, 1) }))).toBe('invalid');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, givenOn: '2026-02-30' }))).toBe('invalid');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, nextDue: DAY }))).toBe('invalid');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, nextDue: 'soon' }))).toBe('invalid');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, name: 'ا'.repeat(80), note: 'ب'.repeat(300), nextDue: addDays(DAY, 1) }))).toBe('resolved');
  });

  test('names and notes refuse control and direction-override characters; a note keeps its line breaks', async () => {
    const b = await customer();
    for (const name of ['داء\nالكلب', 'a\tb', 'a\u202Eb', 'a\u2066b']) expect(await code(b.savePetRecord(RAAD, { ...VACCINE, name }))).toBe('invalid');
    for (const note of ['a\u0007b', 'a\tb', 'a\u202Eb']) expect(await code(b.savePetRecord(RAAD, { ...VACCINE, note }))).toBe('invalid');
    const id = await b.savePetRecord(RAAD, { ...VACCINE, name: 'داء الكلب (DHPP-3)', note: 'سطر\nسطر\r\nسطر' });
    expect((await b.petRecords(RAAD)).find((r) => r.id === id)).toMatchObject({ name: 'داء الكلب (DHPP-3)', note: 'سطر\nسطر\r\nسطر' });
  });

  test('at most 200 records per pet; correcting one still works and deleting one makes room', async () => {
    const b = await customer();
    const start = (await b.petRecords(RAAD)).length;
    let last = '';
    for (let i = start; i < 200; i += 1) last = await b.savePetRecord(RAAD, { ...VACCINE, name: `R${i}` });
    expect(await code(b.savePetRecord(RAAD, VACCINE))).toBe('too_many_records');
    expect(await code(b.savePetRecord(RAAD, { ...VACCINE, id: last, name: 'Fixed' }))).toBe('resolved');
    expect(await code(b.savePetRecord(LULU, VACCINE))).toBe('resolved');
    await b.deletePetRecord(last);
    expect(await code(b.savePetRecord(RAAD, VACCINE))).toBe('resolved');
    expect((await b.petRecords(RAAD)).length).toBe(200);
  });

  test('records need sign-in; an unknown pet is not_your_pet; deleting the pet, or the account, deletes its records', async () => {
    const signedOut = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect(await code(signedOut.petRecords(LULU))).toBe('auth_required');
    expect(await code(signedOut.savePetRecord(LULU, VACCINE))).toBe('auth_required');
    expect(await code(signedOut.deletePetRecord(UNKNOWN))).toBe('auth_required');

    const b = await customer();
    expect(await code(b.petRecords(UNKNOWN))).toBe('not_your_pet');
    expect(await code(b.savePetRecord(UNKNOWN, VACCINE))).toBe('not_your_pet');
    const [first] = await b.petRecords(LULU);
    await b.deletePet(LULU);
    expect(await code(b.petRecords(LULU))).toBe('not_your_pet');
    expect(await code(b.deletePetRecord(first.id))).toBe('not_found');

    const [raad] = await b.petRecords(RAAD);
    await b.deleteAccount();
    await b.verifyCode(PHONE, '123456');
    expect(await code(b.deletePetRecord(raad.id))).toBe('not_found');
  });
});

/** The demo owner's sample pet clinic; `at` moves the clock (same stored state). */
async function clinicOwner() {
  const storage = memoryStorage();
  const backend = createDemoBackend({ now: () => NOW, storage });
  await backend.verifyCode(PHONE, '123456');
  await backend.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: NOW.toISOString() });
  const businessId = await backend.biz.registerBusiness(CLINIC);
  const bookings = await backend.biz.bookings(businessId, '2026-11-21T21:00:00.000Z', '2026-11-23T21:00:00.000Z');
  const petOf = (name: string) => bookings.find((k) => k.personName === name && k.petId)!.petId as string;
  const at = (iso: string) => createDemoBackend({ now: () => new Date(iso), storage });
  const edit = async (change: (raw: { biz: { businesses: { id: string; ownerId: string }[]; bookings: { id: string; start: string; end: string; busyUntil: string; pet?: { id: string } }[] } }) => void) => {
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    change(raw);
    await storage.setItem('demo-state', JSON.stringify(raw));
  };
  return { backend, businessId, lulu: petOf('لولو'), raad: petOf('رعد'), bookings, at, edit };
}

describe('demo pet records at a clinic', () => {
  test("the clinic sees every record of a pet it has a booking for, the owner's marked; nothing of an unknown pet", async () => {
    const { backend, businessId, lulu } = await clinicOwner();
    expect((await backend.biz.clinicPetRecords(businessId, lulu)).map((r) => [r.name, r.addedByOwner, r.clinicNameAr, r.editable])).toEqual([
      ['فحص عام', false, 'عيادة الواحة البيطرية', false],
      ['داء الكلب', true, null, false],
    ]);
    expect(await backend.biz.clinicPetRecords(businessId, UNKNOWN)).toEqual([]);
  });

  test("a record is added after a visit (completed, or confirmed from its day on) and carries the clinic's name; before it, no_visit", async () => {
    const { backend, businessId, lulu, raad, bookings, edit, at } = await clinicOwner();
    const id = await backend.biz.saveClinicRecord(businessId, lulu, { kind: 'checkup', name: ' فحص الأسنان ', givenOn: DAY, nextDue: addDays(DAY, 180) });
    expect((await backend.biz.clinicPetRecords(businessId, lulu))[0]).toMatchObject({
      id, petId: lulu, kind: 'checkup', name: 'فحص الأسنان', givenOn: DAY, nextDue: addDays(DAY, 180), addedByOwner: false,
      businessId, clinicNameAr: 'عيادة التجربة', clinicNameEn: 'Trial Clinic', editable: true,
    });
    // رعد's visit is later today: from its day on the clinic may record it.
    expect(await code(backend.biz.saveClinicRecord(businessId, raad, VACCINE))).toBe('resolved');
    // Moved to tomorrow, it has not happened yet.
    const raadBooking = bookings.find((k) => k.petId === raad)!;
    await edit((raw) => {
      const k = raw.biz.bookings.find((x) => x.id === raadBooking.id)!;
      for (const f of ['start', 'end', 'busyUntil'] as const) k[f] = new Date(Date.parse(k[f]) + 86_400_000).toISOString();
    });
    expect(await code(at(NOW.toISOString()).biz.saveClinicRecord(businessId, raad, VACCINE))).toBe('no_visit');
    expect(await code(backend.biz.saveClinicRecord(businessId, UNKNOWN, VACCINE))).toBe('no_visit');
  });

  test('a clinic too adds at most 200 records per pet', async () => {
    const { backend, businessId, lulu } = await clinicOwner();
    for (let i = (await backend.biz.clinicPetRecords(businessId, lulu)).length; i < 200; i += 1) {
      await backend.biz.saveClinicRecord(businessId, lulu, { ...VACCINE, name: `R${i}` });
    }
    expect(await code(backend.biz.saveClinicRecord(businessId, lulu, VACCINE))).toBe('too_many_records');
    expect((await backend.biz.clinicPetRecords(businessId, lulu)).length).toBe(200);
  });

  test("the clinic corrects its own record within 7 days, never the owner's or another clinic's", async () => {
    const { backend, businessId, lulu, at } = await clinicOwner();
    const id = await backend.biz.saveClinicRecord(businessId, lulu, VACCINE);
    expect(await backend.biz.saveClinicRecord(businessId, lulu, { ...VACCINE, id, name: 'السعار' })).toBe(id);
    expect((await backend.biz.clinicPetRecords(businessId, lulu)).find((r) => r.id === id)?.name).toBe('السعار');
    const others = (await backend.biz.clinicPetRecords(businessId, lulu)).filter((r) => r.id !== id);
    for (const r of others) expect(await code(backend.biz.saveClinicRecord(businessId, lulu, { ...VACCINE, id: r.id }))).toBe('forbidden');
    expect(await code(backend.biz.saveClinicRecord(businessId, lulu, { ...VACCINE, id: UNKNOWN }))).toBe('not_found');

    const later = at('2026-11-29T06:00:00Z'); // 7 days on
    expect((await later.biz.clinicPetRecords(businessId, lulu)).find((r) => r.id === id)?.editable).toBe(false);
    expect(await code(later.biz.saveClinicRecord(businessId, lulu, { ...VACCINE, id }))).toBe('too_late');
  });

  test('once its only booking is cancelled before the visit, the clinic sees only the records it created, and adds none', async () => {
    const { backend, businessId, raad, bookings } = await clinicOwner();
    const own = await backend.biz.saveClinicRecord(businessId, raad, VACCINE);
    expect((await backend.biz.clinicPetRecords(businessId, raad)).length).toBe(2);
    await backend.biz.setStatus(bookings.find((k) => k.petId === raad)!.id, 'cancelled_by_business');
    expect((await backend.biz.clinicPetRecords(businessId, raad)).map((r) => r.id)).toEqual([own]);
    expect(await code(backend.biz.saveClinicRecord(businessId, raad, VACCINE))).toBe('no_visit');
  });

  test('someone who is neither the owner nor staff of the clinic is forbidden', async () => {
    const { businessId, lulu, edit, at } = await clinicOwner();
    await edit((raw) => { raw.biz.businesses.find((x) => x.id === businessId)!.ownerId = '00000000-0000-4000-8000-0000000000aa'; });
    const stranger = at(NOW.toISOString());
    expect(await code(stranger.biz.clinicPetRecords(businessId, lulu))).toBe('forbidden');
    expect(await code(stranger.biz.saveClinicRecord(businessId, lulu, VACCINE))).toBe('forbidden');
  });
});
