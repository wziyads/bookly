import type { BizBooking } from '@/data/bizTypes';

import { affectedCount } from './attention';

const b = (start: string, conflict: boolean) => ({ start, conflict }) as BizBooking;

test('counts upcoming bookings that need attention, not past ones', () => {
  const now = new Date('2026-11-22T06:00:00Z');
  expect(affectedCount([b('2026-11-22T07:00:00Z', true), b('2026-11-22T05:00:00Z', true), b('2026-11-23T07:00:00Z', false)], now)).toBe(1);
});
