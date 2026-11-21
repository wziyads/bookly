import type { MyBooking } from '@/data/types';

import { findExistingBooking } from './existingBooking';

const row = (patch: Partial<MyBooking> = {}): MyBooking => ({
  id: 'b1', businessId: 'biz', businessNameAr: 'منشأة', businessNameEn: 'Biz', businessPhone: null, district: '',
  cancelFreeHours: 2, serviceNameAr: 'قص شعر', serviceNameEn: 'Haircut', staffName: '', start: '2026-11-22T06:30:00.000Z',
  end: '2026-11-22T07:00:00.000Z', price: 30, status: 'confirmed', forSelf: true, personName: 'أحمد', lateCancel: false, notes: '',
  ...patch,
});
const target = { businessId: 'biz', serviceNameAr: 'قص شعر', start: '2026-11-22T06:30:00.000Z' };

test('the same business, service and start is found', () => expect(findExistingBooking([row()], target)?.id).toBe('b1'));
test('the same instant written with another offset still matches', () =>
  expect(findExistingBooking([row({ start: '2026-11-22T09:30:00+03:00' })], target)?.id).toBe('b1'));
test('a pending payment row counts', () => expect(findExistingBooking([row({ status: 'pending_payment' })], target)?.id).toBe('b1'));
test('a cancelled row does not count', () => {
  expect(findExistingBooking([row({ status: 'cancelled_by_customer' })], target)).toBeNull();
  expect(findExistingBooking([row({ status: 'cancelled_by_business' })], target)).toBeNull();
});
test('another start, service or business does not match', () => {
  expect(findExistingBooking([row({ start: '2026-11-22T07:00:00.000Z' })], target)).toBeNull();
  expect(findExistingBooking([row({ serviceNameAr: 'تشذيب' })], target)).toBeNull();
  expect(findExistingBooking([row({ businessId: 'other' })], target)).toBeNull();
});
test('an unreadable start never matches', () => expect(findExistingBooking([row({ start: 'x' })], { ...target, start: 'x' })).toBeNull());
