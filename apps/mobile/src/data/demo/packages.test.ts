import { demoOwner } from '@/test/biz';
import { TEST_NOW } from '@/test/render';

test("in demo, completing a visit uses a session of the client's package, and undoing gives it back", async () => {
  const { backend, businessId } = await demoOwner();
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active && s.staffIds.length > 0);
  const visit = await backend.biz.addWalkIn({ serviceId: service.id, staffId: service.staffIds[0], start: TEST_NOW, name: 'عميل الباقة', phone: '0500000123' });
  const id = await backend.biz.savePackage(businessId, { phone: '0500000123', name: 'عميل الباقة', serviceId: service.id, sessions: 3 });
  await backend.biz.setStatus(visit, 'completed');
  expect((await backend.biz.packages(businessId, '0500000123')).find((p) => p.id === id)?.sessionsLeft).toBe(2);
  await backend.biz.setStatus(visit, 'no_show');
  expect((await backend.biz.packages(businessId)).find((p) => p.id === id)?.sessionsLeft).toBe(3);
});

test('in demo, a service with a package cannot be deleted, and a visit from before the package uses nothing', async () => {
  const { backend, businessId } = await demoOwner();
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active && s.staffIds.length > 0);
  const extra = await backend.biz.saveService(businessId, { sectionId: service.sectionId, nameAr: 'إضافية', nameEn: '', durationMin: 15, bufferMin: 0, price: 10,
    sameGenderStaff: false, throughPrayer: false, needsRoom: false, staffIds: [] });
  await backend.biz.savePackage(businessId, { phone: '0500000124', name: 'ب', serviceId: extra.id, sessions: 2 });
  await expect(backend.biz.deleteService(extra.id)).rejects.toMatchObject({ code: 'in_use' });

  const earlier = await backend.biz.addWalkIn({ serviceId: service.id, staffId: service.staffIds[0], start: '2026-11-21T06:00:00.000Z', name: 'ج', phone: '0500000125' });
  const id = await backend.biz.savePackage(businessId, { phone: '0500000125', name: 'ج', serviceId: service.id, sessions: 2 });
  await backend.biz.setStatus(earlier, 'completed');
  expect((await backend.biz.packages(businessId)).find((p) => p.id === id)?.sessionsLeft).toBe(2);
});
