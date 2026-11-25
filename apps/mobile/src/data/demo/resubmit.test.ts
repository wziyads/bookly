import { SEED } from './seed';
import { createDemoBackend } from './demoBackend';
import type { NewBusiness } from '../bizTypes';
import { PENDING_SAMPLE } from './admin';

const TEST_NOW = '2026-11-22T06:00:00Z';
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const BARBER: NewBusiness = {
  nameAr: 'صالون التجربة', nameEn: 'Trial Salon', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men',
  crNumber: '1010123456', district: 'الصفراء', address: '', phone: '',
};
const code = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };

async function owner(status: 'approved' | 'pending' | 'rejected' | 'suspended') {
  const storage = memoryStorage();
  const make = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  const first = make();
  await first.verifyCode('+966512345678', '123456');
  await first.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: TEST_NOW });
  const id = await first.biz.registerBusiness(BARBER);
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  const row = raw.biz.businesses.find((b: { id: string }) => b.id === id);
  row.status = status;
  row.statusNote = status === 'rejected' ? 'السبب' : '';
  await storage.setItem('demo-state', JSON.stringify(raw));
  return { backend: make(), id, storage, make };
}

test('resubmit turns a rejected business into pending', async () => {
  const { backend, id } = await owner('rejected');
  await backend.biz.resubmit(id);
  expect((await backend.biz.myBusinesses())[0]).toMatchObject({ status: 'pending' });
});

test.each(['approved', 'pending', 'suspended'] as const)('resubmit on a %s business raises invalid', async (status) => {
  const { backend, id } = await owner(status);
  expect(await code(backend.biz.resubmit(id))).toBe('invalid');
});

test('only the owner may resubmit', async () => {
  const { backend } = await owner('rejected');
  expect(await code(backend.biz.resubmit('nope'))).toBe('not_found');
});

describe('name and CR before approval', () => {
  test('they can be changed while rejected or pending, the CR cleaned of digits and spaces', async () => {
    const { backend, id } = await owner('rejected');
    const s = await backend.biz.updateSettings(id, { nameAr: ' اسم جديد ', crNumber: '٢٠٢٠ ٣٠٣٠٤٠' });
    expect(s).toMatchObject({ nameAr: 'اسم جديد', crNumber: '2020303040' });
  });

  test('a bad CR raises bad_cr, an empty name name_required', async () => {
    const { backend, id } = await owner('pending');
    expect(await code(backend.biz.updateSettings(id, { crNumber: '٠١٢٣' }))).toBe('bad_cr');
    expect(await code(backend.biz.updateSettings(id, { nameAr: ' ' }))).toBe('name_required');
  });

  test('once approved they are forbidden to change', async () => {
    const { backend, id } = await owner('approved');
    expect(await code(backend.biz.updateSettings(id, { nameAr: 'آخر' }))).toBe('forbidden');
    expect(await code(backend.biz.updateSettings(id, { crNumber: '2020303040' }))).toBe('forbidden');
  });

  test('while suspended they stay locked too', async () => {
    const { backend, id } = await owner('suspended');
    expect(await code(backend.biz.updateSettings(id, { nameAr: 'آخر' }))).toBe('forbidden');
    expect(await code(backend.biz.updateSettings(id, { crNumber: '2020303040' }))).toBe('forbidden');
  });
});

describe('Plan 26: a resubmission keeps its reason', () => {
  test('the demo resubmit keeps the note and stamps the time', async () => {
    const { backend, id } = await owner('rejected');
    await backend.biz.resubmit(id);
    expect((await backend.biz.myBusinesses())[0]).toMatchObject({ status: 'pending', statusNote: 'السبب' });
  });

  test('the admin list marks it resubmitted; a seeded first sign-up has no stamp', async () => {
    const { backend, id } = await owner('rejected');
    await backend.biz.resubmit(id);
    expect((await backend.admin.listBusinesses('pending')).find((b) => b.id === id)).toMatchObject({ statusNote: 'السبب', statusChangedAt: new Date(TEST_NOW).toISOString() });
    const fresh = await owner('pending');
    expect((await fresh.backend.admin.listBusinesses('pending')).find((b) => b.id === fresh.id)?.statusChangedAt).toBeNull();
  });

  test('an admin decision stamps the change time, as live does, and stays out of the resubmitted tag', async () => {
    const { backend, id } = await owner('rejected');
    await backend.admin.setBusinessStatus(id, 'approved');
    expect((await backend.admin.listBusinesses('approved')).find((b) => b.id === id)?.statusChangedAt).toBe(new Date(TEST_NOW).toISOString());
    await backend.admin.setBusinessStatus(PENDING_SAMPLE.id, 'rejected', 'ناقص');
    expect((await backend.admin.listBusinesses('rejected')).find((b) => b.id === PENDING_SAMPLE.id)?.statusChangedAt).toBe(new Date(TEST_NOW).toISOString());
    await backend.admin.setBusinessStatus(SEED.ids.barber, 'suspended', 'ب');
    expect((await backend.admin.listBusinesses('suspended')).find((b) => b.id === SEED.ids.barber)?.statusChangedAt).toBe(new Date(TEST_NOW).toISOString());
  });

  test('approving a resubmitted business clears the earlier reason', async () => {
    const { backend, id } = await owner('rejected');
    await backend.biz.resubmit(id);
    await backend.admin.setBusinessStatus(id, 'approved');
    expect((await backend.admin.listBusinesses('approved')).find((b) => b.id === id)?.statusNote).toBe('');
  });

  test('the name rules are the server\'s: trimmed, at most 80, at registration and in settings', async () => {
    const { backend, id } = await owner('pending');
    expect(await code(backend.biz.updateSettings(id, { nameAr: 'ا'.repeat(81) }))).toBe('too_long');
    expect((await backend.biz.updateSettings(id, { nameAr: ` ${'ا'.repeat(80)} ` })).nameAr).toBe('ا'.repeat(80));
    expect(await code(backend.biz.registerBusiness({ ...BARBER, nameAr: '  ' }))).toBe('name_required');
    expect(await code(backend.biz.registerBusiness({ ...BARBER, nameAr: 'ب'.repeat(81) }))).toBe('too_long');
  });
});

// Plan 32 (as my_businesses in 0054): a linked staff member sees that the business was rejected or suspended, but the
// admin's reason is the owner's. Demo mode has one user, so the business is given another owner and a staff row is linked.
test("the admin's reason is the owner's: a linked staff member gets the status with an empty note", async () => {
  const { backend, id, storage, make } = await owner('rejected');
  expect(await backend.biz.myBusinesses()).toEqual([expect.objectContaining({ id, role: 'owner', status: 'rejected', statusNote: 'السبب' })]);
  const { userId } = (await backend.getSession())!;
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === id).ownerId = '00000000-0000-4000-8000-0000000000aa';
  const linked = raw.biz.staff.find((s: { businessId: string }) => s.businessId === id);
  linked.profileId = userId;
  await storage.setItem('demo-state', JSON.stringify(raw));
  expect(await make().biz.myBusinesses())
    .toEqual([expect.objectContaining({ id, role: 'staff', staffId: linked.id, status: 'rejected', statusNote: '' })]);
});
