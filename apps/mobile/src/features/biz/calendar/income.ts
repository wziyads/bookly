import type { BizBooking } from '@/data/bizTypes';

/** Completed bookings and what they brought in (VAT-inclusive prices, as stored). */
export function income(bookings: Pick<BizBooking, 'status' | 'price'>[]): { completed: number; total: number } {
  const done = bookings.filter((b) => b.status === 'completed');
  return { completed: done.length, total: Math.round(done.reduce((sum, b) => sum + b.price, 0) * 100) / 100 };
}
