import type { BizBooking } from '@/data/bizTypes';

import { income } from './income';

const b = (status: BizBooking['status'], price: number) => ({ status, price }) as BizBooking;

test('only completed bookings count as income', () => {
  expect(income([b('completed', 30), b('confirmed', 45), b('no_show', 20), b('completed', 45.5), b('cancelled_by_business', 60)]))
    .toEqual({ completed: 2, total: 75.5 });
  expect(income([])).toEqual({ completed: 0, total: 0 });
});
