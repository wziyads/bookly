import { SEED } from './seed';
import { createDemoBackend } from './demoBackend';
import type { NewBusiness } from '../bizTypes';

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
  return { backend: make(), id };
}

test('resubmit turns a rejected business into pending and clears the reason', async () => {
  const { backend, id } = await owner('rejected');
  await backend.biz.resubmit(id);
  expect((await backend.biz.myBusinesses())[0]).toMatchObject({ status: 'pending', statusNote: '' });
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
