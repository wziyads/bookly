import type { MyBooking } from '@/data/types';

import { findExistingBooking } from './existingBooking';

const row = (patch: Partial<MyBooking> = {}): MyBooking => ({
  id: 'b1', businessId: 'biz', businessNameAr: 'منشأة', businessNameEn: 'Biz', businessPhone: null, district: '', districtEn: '',
  cancelFreeHours: 2, serviceNameAr: 'قص شعر', serviceNameEn: 'Haircut', staffName: '', start: '2026-11-22T06:30:00.000Z',
  end: '2026-11-22T07:00:00.000Z', price: 30, status: 'confirmed', forSelf: true, personName: 'أحمد', lateCancel: false, notes: '',
  atHome: false, travelFee: 0, homeAddress: null, groupId: null, groupSize: null, groupArrangement: null,
  busyFrom: '2026-11-22T06:30:00.000Z', petId: null, categorySlug: null,
  ...patch,
});
const target = { businessId: 'biz', serviceNameAr: 'قص شعر', start: '2026-11-22T06:30:00.000Z', forSelf: true, personName: '' };

test('the same business, service and start is found', () => expect(findExistingBooking([row()], target)?.id).toBe('b1'));
test('a person of a group booking is not the lost single booking', () =>
  expect(findExistingBooking([row({ groupId: 'g1', groupSize: 2, groupArrangement: 'together' })], target)).toBeNull());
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

describe('the person must match', () => {
  const guest = (name: string) => ({ ...target, forSelf: false, personName: name });
  test('a self attempt does not match a guest row at the same start', () =>
    expect(findExistingBooking([row({ forSelf: false, personName: 'عمر' })], target)).toBeNull());
  test('a guest attempt does not match a self row at the same start', () =>
    expect(findExistingBooking([row({ forSelf: true, personName: 'أحمد' })], guest('عمر'))).toBeNull());
  test('guest names compare trimmed and ignoring case', () =>
    expect(findExistingBooking([row({ forSelf: false, personName: ' omar ' })], guest('Omar'))?.id).toBe('b1'));
  test('another guest does not match', () =>
    expect(findExistingBooking([row({ forSelf: false, personName: 'Ali' })], guest('Omar'))).toBeNull());
  test('the right person is picked among several rows at the same start', () => {
    const rows = [row({ id: 'self' }), row({ id: 'ali', forSelf: false, personName: 'Ali' }), row({ id: 'omar', forSelf: false, personName: 'Omar' })];
    expect(findExistingBooking(rows, guest('omar'))?.id).toBe('omar');
    expect(findExistingBooking(rows, target)?.id).toBe('self');
  });
});
