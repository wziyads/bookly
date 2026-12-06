import { riyadhDay } from '@/lib/dates';

import type { MyWaiting, Gender, SlotQuery } from '../types';
import { eligibleStaff, homeTravel, isFree, isSiteVisit, offeredTo, slotsFor, startProblem, visitProblem, findService, type StoredBooking, type VenueCalendar } from './rules';

/** A request to be told when a time opens on a full day. `told`: a time opened (the demo has no job; `myWaiting` works it out). */
export interface StoredWaiting { id: string; userId: string; serviceId: string; staffId: string | null; day: string; gender: Gender; atHome: boolean; forSelf: boolean; createdAt: string; told: boolean }
export interface WaitingHost { waiting?: StoredWaiting[] }
export const waitingOf = (st: WaitingHost): StoredWaiting[] => (st.waiting ??= []);

export const MAX_WAITING = 10;
const MIN = 60_000;
const GRID = 30;
const OPEN = 9 * 60;
const CLOSE = 23 * 60;

const riyadhAt = (day: string, minutes: number) => new Date(`${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+03:00`);
const addDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * As the database's _day_state: 'open' when the day has a free time (as slotsFor), 'full' when starts exist that only a booking
 * takes, 'closed' otherwise (not offered to this person, no working staff, too far ahead, hours over, a visit's own limits).
 */
export function dayState(q: SlotQuery, bookings: StoredBooking[], now: Date, calendar?: VenueCalendar): 'open' | 'full' | 'closed' {
  const found = findService(q.serviceId);
  if (!found || !offeredTo(found.business, found.service, q.gender)) return 'closed';
  const { business, service } = found;
  const travel = q.atHome ? homeTravel(business, service) : 0;
  if (typeof travel === 'string') return 'closed';
  if (q.day > addDay(riyadhDay(now), business.maxDaysAhead)) return 'closed';
  if (slotsFor(q, bookings, now, calendar).length > 0) return 'open';
  const staff = eligibleStaff(business, service, q.gender, q.staffId);
  const visit = isSiteVisit(business, service);
  for (let m = OPEN; m + service.durationMin <= CLOSE; m += GRID) {
    const startMs = riyadhAt(q.day, m).getTime();
    if (startProblem(service, startMs, now, travel) || (visit && visitProblem(business, service, startMs, calendar))) continue;
    const endMs = startMs + service.durationMin * MIN;
    // Not free for anyone eligible: a booking is what stands in the way.
    if (staff.some((s) => !isFree(s.id, startMs - travel * MIN, endMs + travel * MIN, bookings))) return 'full';
  }
  return 'closed';
}

/** The person has a confirmed booking of this service on that Riyadh day, for the same one (themselves or a guest). */
export const bookedThatDay = (bookings: StoredBooking[], w: Pick<StoredWaiting, 'userId' | 'serviceId' | 'day' | 'forSelf'>): boolean =>
  bookings.some((b) => b.userId === w.userId && b.serviceId === w.serviceId && b.forSelf === w.forSelf && b.status === 'confirmed' && riyadhDay(new Date(b.start)) === w.day);

/** What `myWaiting` lists: the person's rows from today on, soonest first. `visible` says if the business is shown and the staff member active. */
export function listWaiting(st: WaitingHost & { bookings: StoredBooking[] }, userId: string, now: Date, calendar: VenueCalendar | undefined,
  describe: (w: StoredWaiting) => Omit<MyWaiting, 'id' | 'day' | 'gender' | 'atHome' | 'forSelf' | 'told'> | null): MyWaiting[] {
  const today = riyadhDay(now);
  const out: MyWaiting[] = [];
  const mine = waitingOf(st).filter((w) => w.userId === userId && w.day >= today)
    .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const w of mine) {
    if (bookedThatDay(st.bookings, w)) continue;
    const names = describe(w);
    if (!names) continue;
    // The database's job tells once; the demo, which has none, counts a day that has a free time as opened, for good.
    if (!w.told && dayState({ serviceId: w.serviceId, day: w.day, gender: w.gender, ...(w.staffId ? { staffId: w.staffId } : null), ...(w.atHome ? { atHome: true } : null) }, st.bookings, now, calendar) === 'open') w.told = true;
    out.push({ id: w.id, ...names, day: w.day, gender: w.gender, atHome: w.atHome, forSelf: w.forSelf, told: w.told });
  }
  return out;
}
