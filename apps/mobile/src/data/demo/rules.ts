import { riyadhDay } from '@/lib/dates';

import type { BookingStatus, BusinessDetail, Gender, PublicStaff, Service, Slot, SlotQuery } from '../types';
import { BUSINESSES } from './seed';

export interface StoredBooking {
  id: string; userId: string; businessId: string; serviceId: string; staffId: string;
  start: string; end: string; status: BookingStatus; forSelf: boolean;
  personName: string; personGender: Gender; price: number; notes: string;
}

const MIN = 60_000;
const GRID = 30; // minutes
const OPEN = 9 * 60;
const CLOSE = 23 * 60;
const LEAD = 30; // minutes before now a slot may start

export const isActive = (s: BookingStatus) => s === 'confirmed' || s === 'pending_payment';
/** A self booking is one person whatever the profile name was at the time; a guest is told apart by name. */
export const personKey = (b: Pick<StoredBooking, 'userId' | 'forSelf' | 'personName'>) =>
  b.forSelf ? `${b.userId}|self` : `${b.userId}|guest|${b.personName.trim().toLowerCase()}`;

/** A Riyadh wall-clock moment (Riyadh is UTC+3 all year). */
const riyadhAt = (day: string, minutes: number) =>
  new Date(`${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+03:00`);

export function findService(serviceId: string): { business: BusinessDetail; service: Service } | null {
  for (const business of BUSINESSES) {
    const service = business.services.find((s) => s.id === serviceId);
    if (service) return { business, service };
  }
  return null;
}

export const staffWho = (business: BusinessDetail, service: Service): PublicStaff[] =>
  business.staff.filter((m) => m.sectionId === service.sectionId && m.serviceIds.includes(service.id));

export const endOf = (startMs: number, service: Service) => new Date(startMs + service.durationMin * MIN).toISOString();

export function isFree(staffId: string, startMs: number, endMs: number, bookings: StoredBooking[]): boolean {
  return !bookings.some((b) => b.staffId === staffId && isActive(b.status)
    && Date.parse(b.start) < endMs && Date.parse(b.end) > startMs);
}

export function overlaps(a: StoredBooking, startMs: number, endMs: number): boolean {
  return isActive(a.status) && Date.parse(a.start) < endMs && Date.parse(a.end) > startMs;
}

/** null when the start is bookable in principle (on the grid, inside the shift, far enough ahead). */
export function startProblem(service: Service, startMs: number, now: Date): 'too_soon' | 'unavailable' | null {
  const day = riyadhDay(new Date(startMs));
  const minutes = (startMs - riyadhAt(day, 0).getTime()) / MIN;
  if (minutes % GRID !== 0 || minutes < OPEN || minutes + service.durationMin > CLOSE) return 'unavailable';
  return startMs < now.getTime() + LEAD * MIN ? 'too_soon' : null;
}

export function eligibleStaff(business: BusinessDetail, service: Service, gender: Gender, staffId?: string): PublicStaff[] {
  return staffWho(business, service).filter((m) => (!staffId || m.id === staffId)
    && (!service.sameGenderStaff || m.gender === gender));
}

export function slotsFor(q: SlotQuery, bookings: StoredBooking[], now: Date): Slot[] {
  const found = findService(q.serviceId);
  if (!found || found.service.gender !== q.gender) return [];
  const { business, service } = found;
  const staff = eligibleStaff(business, service, q.gender, q.staffId);
  const slots: Slot[] = [];
  for (let m = OPEN; m + service.durationMin <= CLOSE; m += GRID) {
    const startMs = riyadhAt(q.day, m).getTime();
    if (startProblem(service, startMs, now)) continue;
    const endMs = startMs + service.durationMin * MIN;
    const staffIds = staff.filter((s) => isFree(s.id, startMs, endMs, bookings)).map((s) => s.id);
    if (staffIds.length) slots.push({ start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), staffIds });
  }
  return slots;
}

/** The free staff member with the fewest active bookings that day, or null. */
export function leastBusy(candidates: PublicStaff[], startMs: number, endMs: number, bookings: StoredBooking[]): PublicStaff | null {
  const day = riyadhDay(new Date(startMs));
  const load = (s: PublicStaff) => bookings.filter((b) => b.staffId === s.id && isActive(b.status) && riyadhDay(new Date(b.start)) === day).length;
  const free = candidates.filter((s) => isFree(s.id, startMs, endMs, bookings));
  return free.reduce<PublicStaff | null>((best, s) => (best === null || load(s) < load(best) ? s : best), null);
}
