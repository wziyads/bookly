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
export async function demoOwner(input: Partial<NewBusiness> = {}, storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const businessId = await backend.biz.registerBusiness({ ...SAMPLE_BARBER, ...input });
  return { backend, businessId, storage };
}

/** Renders `ui` in business mode for the demo owner's sample business. */
export async function renderInBusiness(ui: ReactElement, opts: Omit<RenderOptions, 'backend' | 'signedIn'> & { input?: Partial<NewBusiness> } = {}) {
  const { backend, businessId } = await demoOwner(opts.input);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const r = await renderWithProviders(ui, { ...opts, backend });
  return { ...r, businessId };
}

/**
 * Renders `ui` in business mode as a linked staff member of the sample barber. Demo mode has one user, so the
 * stored state is changed directly: the business gets another owner and the second staff row is linked to the user.
 */
export async function renderAsStaff(ui: ReactElement, opts: Omit<RenderOptions, 'backend' | 'signedIn'> = {}) {
  const { businessId, storage } = await demoOwner();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === businessId).ownerId = '00000000-0000-4000-8000-0000000000aa';
  const staff = raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[1];
  staff.profileId = DEMO_USER;
  await storage.setItem('demo-state', JSON.stringify(raw));
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const r = await renderWithProviders(ui, { ...opts, backend });
  return { ...r, businessId, staffId: staff.id as string, staffName: staff.name as string };
}

/** The demo owner's sample business put back to `status` (stored state edited, then a fresh backend over it). */
export async function ownerWithStatus(status: 'pending' | 'rejected' | 'suspended', input: Partial<NewBusiness> = {}) {
  const { businessId, storage } = await demoOwner(input);
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  const row = raw.biz.businesses.find((b: { id: string }) => b.id === businessId);
  row.status = status;
  row.statusNote = status === 'rejected' ? 'السجل التجاري لا يطابق الاسم' : '';
  await storage.setItem('demo-state', JSON.stringify(raw));
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  return { backend, businessId, storage };
}

/** The sample business, ready to render later: read ids from the backend first, then render. */
export async function businessSetup(input: Partial<NewBusiness> = {}) {
  const { backend, businessId } = await demoOwner(input);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  return { backend, businessId, render: (ui: ReactElement) => renderWithProviders(ui, { backend }) };
}

/**
 * A signed-in demo user who has been added (by phone) as staff at a business someone else owns, not yet linked.
 * Demo mode has one user, so the stored state is changed directly.
 */
export async function demoInvitee() {
  const { businessId, storage } = await demoOwner();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === businessId).ownerId = '00000000-0000-4000-8000-0000000000aa';
  const staff = raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[1];
  Object.assign(staff, { phone: '+966500000001', profileId: null, declined: false });
  await storage.setItem('demo-state', JSON.stringify(raw));
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  return { backend, businessId, staffId: staff.id as string, staffName: staff.name as string };
}
