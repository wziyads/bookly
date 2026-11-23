import type { BizBooking, BookingsOptions } from '@/data/bizTypes';
import type { Backend } from '@/data/backend';
import { addDays, riyadhDay } from '@/lib/dates';

import { daysRange } from './range';

const PIECE = 31; // the server's largest range

/** Upcoming bookings flagged "needs attention". */
export const affectedCount = (bookings: Pick<BizBooking, 'start' | 'conflict'>[], now: Date): number =>
  bookings.filter((b) => b.conflict && Date.parse(b.start) > now.getTime()).length;

/** Bookings from today through `days` days ahead, asked for in pieces the server accepts. */
export async function bookingsAhead(backend: Backend, businessId: string, now: Date, days: number, opts: BookingsOptions = {}): Promise<BizBooking[]> {
  const today = riyadhDay(now);
  const out: BizBooking[] = [];
  const seen = new Set<string>();
  for (let start = 0; start <= days; start += PIECE) {
    const { from, to } = daysRange(addDays(today, start), Math.min(PIECE, days + 1 - start));
    for (const b of await backend.biz.bookings(businessId, from, to, opts)) {
      if (!seen.has(b.id)) { seen.add(b.id); out.push(b); }
    }
  }
  return out;
}

/** Asks the server afresh how many upcoming bookings, across the whole booking window, an edit left uncovered. */
export async function countAffected(backend: Backend, businessId: string, now: Date): Promise<number> {
  const { maxDaysAhead } = await backend.biz.getSettings(businessId);
  return affectedCount(await bookingsAhead(backend, businessId, now, maxDaysAhead), now);
}
