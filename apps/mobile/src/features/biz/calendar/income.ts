import type { BizBooking } from '@/data/bizTypes';

/** Completed bookings and what they brought in (VAT-inclusive prices, as stored), with a home visit's travel fee. */
export function income(bookings: Pick<BizBooking, 'status' | 'price' | 'atHome' | 'travelFee'>[]): { completed: number; total: number } {
  const done = bookings.filter((b) => b.status === 'completed');
  return { completed: done.length, total: Math.round(done.reduce((sum, b) => sum + b.price + (b.atHome ? b.travelFee : 0), 0) * 100) / 100 };
}
