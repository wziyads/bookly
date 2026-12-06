import { riyadhDay } from '@/lib/dates';

import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 54: closing a business for good in demo mode, with the database's rules and error codes (0066). The shared cases are in
// biz.contract.ts; these are the ones that need the demo's sample data and its admin.
const NOW = new Date('2026-11-22T06:00:00Z');
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const BARBER: NewBusiness = {
  nameAr: 'صالون التجربة', nameEn: 'Trial Salon', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men',
  crNumber: '1010123456', district: 'الصفراء', address: '', phone: '',
};
async function owner(input: NewBusiness = BARBER, admin = true, storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => NOW, storage, admin });
  await backend.verifyCode('+966512345678', '123456');
  await backend.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: NOW.toISOString() });
  const businessId = await backend.biz.registerBusiness(input);
  return { backend, businessId };
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
};
const window = () => {
  const from = new Date(`${riyadhDay(NOW)}T00:00:00+03:00`);
  return [from.toISOString(), new Date(from.getTime() + 3 * 86_400_000).toISOString()] as const;
};

test('the summary counts the upcoming bookings and the packages with sessions left', async () => {
  const { backend, businessId } = await owner();
  const upcoming = (await backend.biz.bookings(businessId, ...window())).filter((b) => b.status === 'confirmed' && Date.parse(b.start) > NOW.getTime());
  expect(upcoming.length).toBeGreaterThan(0);
  expect(await backend.biz.closingSummary(businessId)).toEqual({ upcoming: upcoming.length, packages: 0 });
  const service = (await backend.biz.listServices(businessId))[0];
  const id = await backend.biz.savePackage(businessId, { phone: '+966500000201', name: 'عميل', serviceId: service.id, sessions: 4, expiresOn: null, note: '' });
  await backend.biz.savePackage(businessId, { phone: '+966500000202', name: 'عميل', serviceId: service.id, sessions: 3, expiresOn: '2099-01-01', note: '' });
  expect((await backend.biz.closingSummary(businessId)).packages).toBe(2);
  await backend.biz.closePackage(id); // closed ones are not counted
  expect((await backend.biz.closingSummary(businessId)).packages).toBe(1);
});

test('closing cancels the upcoming bookings, keeps the past ones, closes for good and refuses what the database refuses', async () => {
  const { backend, businessId } = await owner();
  const before = await backend.biz.bookings(businessId, ...window(), { includeCancelled: true });
  const upcoming = before.filter((b) => b.status === 'confirmed' && Date.parse(b.start) > NOW.getTime());
  const kept = before.filter((b) => !upcoming.includes(b));
  expect(await backend.biz.closeBusiness(businessId)).toBe(upcoming.length);
  const after = await backend.biz.bookings(businessId, ...window(), { includeCancelled: true });
  for (const k of upcoming) expect(after.find((b) => b.id === k.id)?.status).toBe('cancelled_by_business');
  for (const k of kept) expect(after.find((b) => b.id === k.id)?.status).toBe(k.status); // the walk-in and the finished visit stay
  expect((await backend.biz.myBusinesses())[0]).toMatchObject({ id: businessId, status: 'closed', statusNote: '' });
  expect(await code(backend.biz.closeBusiness(businessId))).toBe('invalid_transition');
  expect(await code(backend.biz.updateSettings(businessId, { prayerMinutes: 20 }))).toBe('forbidden');
  expect(await code(backend.biz.resubmit(businessId))).toBe('invalid');
  const service = (await backend.biz.listServices(businessId))[0];
  const staff = (await backend.biz.listStaff(businessId))[0];
  expect(await code(backend.biz.addWalkIn({ serviceId: service.id, staffId: staff.id, start: new Date(NOW.getTime() + 3_600_000).toISOString(), name: 'x' }))).toBe('unavailable');
  expect(await backend.biz.closingSummary(businessId)).toEqual({ upcoming: 0, packages: 0 });
  // nothing new is taken on (a package, a service, a team member); what is there can still be changed
  expect(await code(backend.biz.savePackage(businessId, { phone: '+966500000203', name: 'x', serviceId: service.id, sessions: 2 }))).toBe('forbidden');
  expect(await code(backend.biz.saveService(businessId, { ...service, id: undefined }))).toBe('forbidden');
  expect(await code(backend.biz.saveStaff(businessId, { ...staff, id: undefined, phone: '' }))).toBe('forbidden');
  expect(await code(backend.biz.saveStaff(businessId, { ...staff, title: 'سابقًا', phone: staff.phone ?? '' }))).toBe('resolved');
  expect(await code(backend.biz.setStaffActive(staff.id, false))).toBe('resolved');
});

test('the admin sees it under closed, cannot change it, and never sets closed', async () => {
  const { backend, businessId } = await owner();
  expect(await code(backend.admin.setBusinessStatus(businessId, 'closed' as never, 'x'))).toBe('invalid');
  await backend.biz.closeBusiness(businessId);
  expect((await backend.admin.listBusinesses('closed')).map((b) => b.id)).toEqual([businessId]);
  expect((await backend.admin.listBusinesses('approved')).some((b) => b.id === businessId)).toBe(false);
  for (const status of ['approved', 'suspended', 'rejected', 'closed'] as const) {
    expect(await code(backend.admin.setBusinessStatus(businessId, status as 'approved', 'x'))).toBe('invalid_transition');
  }
  expect((await backend.admin.listBusinesses('closed'))[0].status).toBe('closed');
});

test('only the owner closes: a staff member is refused, and so is the summary', async () => {
  const storage = memoryStorage();
  const { backend, businessId } = await owner(BARBER, true, storage);
  const userId = (await backend.getSession())!.userId;
  // The demo has one user: hand the business to someone else and link the user as its second staff member.
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === businessId).ownerId = '00000000-0000-4000-8000-0000000000aa';
  raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[1].profileId = userId;
  await storage.setItem('demo-state', JSON.stringify(raw));
  const staff = createDemoBackend({ now: () => NOW, storage });
  expect(await code(staff.biz.closeBusiness(businessId))).toBe('forbidden');
  expect(await code(staff.biz.closingSummary(businessId))).toBe('forbidden');
  expect((await staff.biz.myBusinesses())[0].status).toBe('approved');
});

test('a venue closes too: its upcoming hall bookings are cancelled and counted', async () => {
  const { backend, businessId } = await owner({ ...BARBER, categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  const from = new Date(NOW.getTime() - 86_400_000).toISOString();
  const to = new Date(NOW.getTime() + 30 * 86_400_000).toISOString();
  const hall = await backend.biz.venueBookings(businessId, from, to, true);
  const upcoming = hall.filter((b) => (b.status === 'confirmed' || b.status === 'pending_payment') && Date.parse(b.start) > NOW.getTime());
  expect(upcoming.length).toBeGreaterThan(0);
  const visits = (await backend.biz.bookings(businessId, from, to)).filter((b) => b.status === 'confirmed' && Date.parse(b.start) > NOW.getTime()).length;
  expect(await backend.biz.closingSummary(businessId)).toEqual({ upcoming: upcoming.length + visits, packages: 0 });
  expect(await backend.biz.closeBusiness(businessId)).toBe(upcoming.length + visits);
  const after = await backend.biz.venueBookings(businessId, from, to, true);
  for (const k of upcoming) expect(after.find((b) => b.id === k.id)?.status).toBe('cancelled_by_business');
});

test('deleting the account: refused while a business is open, allowed once it is closed', async () => {
  const { backend, businessId } = await owner();
  expect(await code(backend.deleteAccount())).toBe('owns_business');
  await backend.biz.closeBusiness(businessId);
  expect(await code(backend.deleteAccount())).toBe('resolved');
  expect(await backend.getSession()).toBeNull();
});
