import type { BizBooking } from '@/data/bizTypes';

import type { Backend } from '@/data/backend';

import { affectedCount, countAffected } from './attention';

const b = (start: string, conflict: boolean) => ({ start, conflict }) as BizBooking;

test('counts upcoming bookings that need attention, not past ones', () => {
  const now = new Date('2026-11-22T06:00:00Z');
  expect(affectedCount([b('2026-11-22T07:00:00Z', true), b('2026-11-22T05:00:00Z', true), b('2026-11-23T07:00:00Z', false)], now)).toBe(1);
});

describe('countAffected', () => {
  test('looks across the whole booking window in pieces the server accepts', async () => {
    const now = new Date('2026-11-22T06:00:00Z');
    const far = { start: '2027-01-01T07:00:00.000Z', conflict: true } as BizBooking; // 40 days ahead
    const bookings = jest.fn(async (_id: string, from: string, to: string) =>
      (Date.parse(far.start) >= Date.parse(from) && Date.parse(far.start) < Date.parse(to) ? [far] : []));
    const backend = { biz: { getSettings: async () => ({ maxDaysAhead: 60 }), bookings } } as unknown as Backend;
    expect(await countAffected(backend, 'b', now)).toBe(1);
    const spans = bookings.mock.calls.map(([, from, to]) => [Date.parse(from), Date.parse(to)]);
    for (const [from, to] of spans) expect(to - from).toBeLessThanOrEqual(31 * 86_400_000);
    expect(Math.max(...spans.map(([, to]) => to))).toBeGreaterThanOrEqual(Date.parse('2027-01-21T00:00:00+03:00'));
  });
});
