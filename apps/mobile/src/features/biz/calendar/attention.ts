import type { BizBooking } from '@/data/bizTypes';
import type { Backend } from '@/data/backend';

import { daysRange } from './range';
import { riyadhDay } from '@/lib/dates';

/** Upcoming bookings flagged "needs attention". */
export const affectedCount = (bookings: Pick<BizBooking, 'start' | 'conflict'>[], now: Date): number =>
  bookings.filter((b) => b.conflict && Date.parse(b.start) > now.getTime()).length;

/** Asks the server afresh how many bookings in the next 31 days an edit left uncovered. */
export async function countAffected(backend: Backend, businessId: string, now: Date): Promise<number> {
  const { from, to } = daysRange(riyadhDay(now), 31);
  return affectedCount(await backend.biz.bookings(businessId, from, to), now);
}
