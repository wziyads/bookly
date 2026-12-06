import { MY_BOOKINGS_PAGE, type Backend } from '@/data/backend';
import type { MyBooking } from '@/data/types';

import { TEST_NOW } from './render';

/** 2026-11-22 is "today" in tests (09:00 in Riyadh); these start at the given hour that day, Riyadh time. */
export const riyadhAt = (hour: number, day = '2026-11-22'): string =>
  new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+03:00`).toISOString();

/** `busyFrom` follows the start unless given (a visit in the shop is busy from its start). */
export const makeBooking = (o: Partial<MyBooking> = {}): MyBooking => ({
  id: 'bk-1',
  businessId: 'biz-1',
  businessNameAr: 'صالون الأناقة',
  businessNameEn: 'Elegance Salon',
  businessPhone: '+966501234567',
  district: 'الفايزية',
  districtEn: '',
  cancelFreeHours: 2,
  serviceNameAr: 'قص شعر',
  serviceNameEn: 'Haircut',
  staffName: 'خالد',
  start: riyadhAt(13),
  end: riyadhAt(14),
  price: 50,
  status: 'confirmed',
  forSelf: true,
  personName: 'تجربة',
  lateCancel: false,
  notes: '',
  atHome: false,
  travelFee: 0,
  homeAddress: null,
  groupId: null,
  groupSize: null,
  groupArrangement: null,
  busyFrom: o.start ?? riyadhAt(13),
  petId: null,
  categorySlug: null,
  ...o,
});

/** Makes the backend's my-bookings and cancel work over this list, split into upcoming and past and paged like the real one. */
export function stubBookings(backend: Backend, list: MyBooking[]) {
  const now = () => Date.parse(TEST_NOW);
  const isUpcoming = (b: MyBooking) => b.status === 'confirmed' && Date.parse(b.start) >= now();
  const myBookings = jest.spyOn(backend, 'myBookings').mockImplementation(async (upcoming, offset = 0) =>
    list.filter((b) => isUpcoming(b) === upcoming).sort((a, b) => (upcoming ? 1 : -1) * (Date.parse(a.start) - Date.parse(b.start)))
      .slice(offset, offset + MY_BOOKINGS_PAGE).map((b) => ({ ...b })),
  );
  const cancelBooking = jest.spyOn(backend, 'cancelBooking').mockImplementation(async (id) => {
    const b = list.find((x) => x.id === id);
    if (b) b.status = 'cancelled_by_customer';
  });
  return { myBookings, cancelBooking };
}
