import type { BizBooking, BookingsOptions } from '@/data/bizTypes';
import type { Backend } from '@/data/backend';
import { addDays, riyadhDay } from '@/lib/dates';

import { daysRange } from './range';

const PIECE = 31; // the server's largest range
const AT_ONCE = 4; // pieces asked for at the same time

/** Upcoming bookings flagged "needs attention". */
export const affectedCount = (bookings: Pick<BizBooking, 'start' | 'conflict'>[], now: Date): number =>
  bookings.filter((b) => b.conflict && Date.parse(b.start) > now.getTime()).length;

/** Runs `run` on each item, at most `limit` at a time; the answers keep the items' order. The first failure fails it all. */
async function inPool<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { out[i] = await run(items[i]); } catch (e) { failed = true; throw e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Bookings from today through `days` days ahead, asked for in pieces the server accepts, a few at a time. */
export async function bookingsAhead(backend: Backend, businessId: string, now: Date, days: number, opts: BookingsOptions = {}): Promise<BizBooking[]> {
  const today = riyadhDay(now);
  const pieces: { from: string; to: string }[] = [];
  for (let start = 0; start <= days; start += PIECE) pieces.push(daysRange(addDays(today, start), Math.min(PIECE, days + 1 - start)));
  const answers = await inPool(pieces, AT_ONCE, ({ from, to }) => backend.biz.bookings(businessId, from, to, opts));
  // Piece by piece, in the server's order within each; a booking that spans two pieces is kept once.
  const out: BizBooking[] = [];
  const seen = new Set<string>();
  for (const b of answers.flat()) {
    if (!seen.has(b.id)) { seen.add(b.id); out.push(b); }
  }
  return out;
}

/** Asks the server afresh how many upcoming bookings, across the whole booking window, an edit left uncovered. */
export async function countAffected(backend: Backend, businessId: string, now: Date): Promise<number> {
  const { maxDaysAhead } = await backend.biz.getSettings(businessId);
  return affectedCount(await bookingsAhead(backend, businessId, now, maxDaysAhead), now);
}
