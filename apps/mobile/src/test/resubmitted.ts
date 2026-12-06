import { createDemoBackend } from '@/data/demo/demoBackend';
import type { NewBusiness } from '@/data/bizTypes';

import { memoryStorage, TEST_NOW } from './render';

const BARBER: NewBusiness = {
  nameAr: 'صالون التجربة', nameEn: 'Trial Salon', categorySlug: 'barber', cityId: '', serves: 'men',
  crNumber: '1010123456', district: 'الصفراء', address: '', phone: '',
};
export const NOTE = 'السجل التجاري لا يطابق الاسم';

/** A demo admin who also owns a business in the given state: 'rejected' was turned down, 'resubmitted' was turned down and sent back. */
export async function adminWithBusiness(state: 'rejected' | 'resubmitted') {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const cities = await backend.listCities();
  const id = await backend.biz.registerBusiness({ ...BARBER, cityId: cities[0].id });
  await backend.admin.setBusinessStatus(id, 'rejected', NOTE);
  if (state === 'resubmitted') await backend.biz.resubmit(id);
  return { backend, id };
}

/** A demo admin who also owns a business the owner closed for good (Plan 54). */
export async function adminWithClosedBusiness() {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const cities = await backend.listCities();
  const id = await backend.biz.registerBusiness({ ...BARBER, cityId: cities[0].id });
  await backend.biz.closeBusiness(id);
  return { backend, id };
}
