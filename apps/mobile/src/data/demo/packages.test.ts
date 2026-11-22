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
