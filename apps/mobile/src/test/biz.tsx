import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactElement } from 'react';

import type { NewBusiness } from '@/data/bizTypes';
import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';

import { memoryStorage, renderWithProviders, TEST_NOW, type RenderOptions } from './render';

export const DEMO_USER = '00000000-0000-4000-8000-f00000000001';
export const SAMPLE_BARBER: NewBusiness = {
  nameAr: 'صالون التجربة', nameEn: 'Trial Salon', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men',
  crNumber: '1010123456', district: 'الصفراء', address: '', phone: '',
};

/** A signed-in demo user who registered a sample barber (approved, with sample data). */
export async function demoOwner(input: Partial<NewBusiness> = {}) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const businessId = await backend.biz.registerBusiness({ ...SAMPLE_BARBER, ...input });
  return { backend, businessId };
}

/** Renders `ui` in business mode for the demo owner's sample business. */
export async function renderInBusiness(ui: ReactElement, opts: Omit<RenderOptions, 'backend' | 'signedIn'> & { input?: Partial<NewBusiness> } = {}) {
  const { backend, businessId } = await demoOwner(opts.input);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const r = await renderWithProviders(ui, { ...opts, backend });
  return { ...r, businessId };
}
