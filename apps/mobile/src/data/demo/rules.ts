import { prayerTimesFor } from '@app/core';

import { riyadhDay } from '@/lib/dates';
import { AppError, type AppErrorCode } from '@/lib/errors';

import {
  isPetClinic, type BookingStatus, type BusinessDetail, type Gender, type GroupArrangement, type HomeLocation, type PublicStaff, type Service,
  type Slot, type SlotQuery,
} from '../types';
import { venueUnavailable, type HeldVenueBooking, type VenueModel } from '../venue';
import { BUSINESSES, DEMO_HOME } from './seed';

export interface StoredBooking {
  id: string; userId: string; businessId: string; serviceId: string; staffId: string;
  start: string; end: string; status: BookingStatus; forSelf: boolean;
  /** The booker's profile gender for a pet, which may be missing (it plays no part at a pet clinic). */
  personName: string; personGender: Gender | null; price: number; notes: string;
  /** The staff member's busy time, travel included (state saved before home visits has the service time only). */
  busyFrom?: string; busyUntil?: string;
  atHome?: boolean; travelFee?: number; home?: HomeLocation;
  /** A person of a group booking (state saved before groups has none). */
  groupId?: string; groupArrangement?: GroupArrangement;
  /** The booker's pet a pet-clinic booking is for (its name is the person's name). */
  petId?: string;
}

const MIN = 60_000;
const GRID = 30; // minutes
const OPEN = 9 * 60;
const CLOSE = 23 * 60;
const LEAD = 30; // minutes before now a slot may start

export const isActive = (s: BookingStatus) => s === 'confirmed' || s === 'pending_payment';
/** A self booking is one person whatever the profile name was at the time; a pet by its id; a guest is told apart by name. */
export const personKey = (b: Pick<StoredBooking, 'userId' | 'forSelf' | 'personName' | 'petId'>) =>
  b.forSelf ? `${b.userId}|self` : b.petId ? `${b.userId}|pet|${b.petId}` : `${b.userId}|guest|${b.personName.trim().toLowerCase()}`;

/** A Riyadh wall-clock moment (Riyadh is UTC+3 all year). */
const riyadhAt = (day: string, minutes: number) =>
  new Date(`${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+03:00`);

/** A service, or a venue's site visit (0043, listed apart from its services). */
export function findService(serviceId: string): { business: BusinessDetail; service: Service } | null {
  for (const business of BUSINESSES) {
    const service = business.services.find((s) => s.id === serviceId) ?? business.siteVisits?.find((s) => s.id === serviceId);
    if (service) return { business, service };
  }
  return null;
}

/** A venue's site visit (0043): free, the booker's own, for anyone whatever their gender. */
export const isSiteVisit = (business: BusinessDetail, service: Pick<Service, 'id'>): boolean =>
  (business.siteVisits ?? []).some((s) => s.id === service.id);

// The demo venue's visit hours (0043): its supervisor's, Saturday to Thursday 16:00–22:00; it closes 30 minutes for each
// prayer (from the call; the evening prayer as the app computes it), so a visit never runs into one.
const VISIT_DAYS = [6, 0, 1, 2, 3, 4];
const VISIT_OPEN = 16 * 60;
const VISIT_CLOSE = 22 * 60;
const PRAYER_MIN = 30;

/** The venue's own calendar a site visit is checked against (0047): its events and its model (closures). */
export interface VenueCalendar { held: HeldVenueBooking[]; model: VenueModel | null }

/**
 * Why a site visit cannot start then: outside its hours (not_on_shift), into a prayer time (prayer) or while the venue is
 * booked or closed (venue_busy); null when it can.
 */
export function visitProblem(business: BusinessDetail, service: Service, startMs: number, calendar?: VenueCalendar): 'not_on_shift' | 'prayer' | 'venue_busy' | null {
  const day = riyadhDay(new Date(startMs));
  const minutes = (startMs - riyadhAt(day, 0).getTime()) / MIN;
  if (!VISIT_DAYS.includes(new Date(`${day}T12:00:00Z`).getUTCDay()) || minutes < VISIT_OPEN || minutes + service.durationMin > VISIT_CLOSE) {
    return 'not_on_shift';
  }
  const endMs = startMs + service.durationMin * MIN;
  if (business.closesForPrayer && business.lat !== null && business.lng !== null) {
    const p = prayerTimesFor({ lat: business.lat, lng: business.lng }, day);
    if ([p.fajr, p.dhuhr, p.asr, p.maghrib, p.isha].some((t) => startMs < t.getTime() + PRAYER_MIN * MIN && endMs > t.getTime())) return 'prayer';
  }
  return calendar?.model && venueUnavailable(calendar.model, calendar.held, startMs, endMs) ? 'venue_busy' : null;
}

export const staffWho = (business: BusinessDetail, service: Service): PublicStaff[] =>
  business.staff.filter((m) => m.sectionId === service.sectionId && m.serviceIds.includes(service.id));

export const endOf = (startMs: number, service: Service) => new Date(startMs + service.durationMin * MIN).toISOString();

/** Free over this busy time, compared with each booking's busy time (travel included). */
export function isFree(staffId: string, startMs: number, endMs: number, bookings: StoredBooking[]): boolean {
  return !bookings.some((b) => b.staffId === staffId && isActive(b.status)
    && Date.parse(b.busyFrom ?? b.start) < endMs && Date.parse(b.busyUntil ?? b.end) > startMs);
}

/** Minutes of travel each way for a home visit, or why the service cannot be had at home. */
export function homeTravel(business: BusinessDetail, service: Service): number | 'home_unavailable' | 'no_location' {
  if (!(business.homeVisits && service.homeVisit)) return 'home_unavailable';
  if (business.lat === null || business.lng === null) return 'no_location';
  return DEMO_HOME.travelMin;
}

export function overlaps(a: StoredBooking, startMs: number, endMs: number): boolean {
  return isActive(a.status) && Date.parse(a.start) < endMs && Date.parse(a.end) > startMs;
}

/**
 * null when the start is bookable in principle (on the grid, inside the shift, far enough ahead). A home visit's
 * travel each way must fit inside the shift too, and the notice counts from when the staff member leaves.
 */
export function startProblem(service: Service, startMs: number, now: Date, travelMin = 0): 'too_soon' | 'unavailable' | null {
  const day = riyadhDay(new Date(startMs));
  const minutes = (startMs - riyadhAt(day, 0).getTime()) / MIN;
  if (minutes % GRID !== 0 || minutes - travelMin < OPEN || minutes + service.durationMin + travelMin > CLOSE) return 'unavailable';
  return startMs - travelMin * MIN < now.getTime() + LEAD * MIN ? 'too_soon' : null;
}

/** At a pet clinic the booker's gender plays no part (0037), so it may be missing there. */
export function eligibleStaff(business: BusinessDetail, service: Service, gender: Gender | null, staffId?: string): PublicStaff[] {
  return staffWho(business, service).filter((m) => (!staffId || m.id === staffId)
    && (!service.sameGenderStaff || isPetClinic(business) || m.gender === gender));
}

/** A service is offered to this gender: its own section's, or anyone's at a pet clinic; a venue's site visit to anyone. */
export const offeredTo = (business: BusinessDetail, service: Service, gender: Gender | null): boolean =>
  isPetClinic(business) || isSiteVisit(business, service) || service.gender === gender;

export function slotsFor(q: SlotQuery, bookings: StoredBooking[], now: Date, calendar?: VenueCalendar): Slot[] {
  const found = findService(q.serviceId);
  if (!found || !offeredTo(found.business, found.service, q.gender)) return [];
  const { business, service } = found;
  const travel = q.atHome ? homeTravel(business, service) : 0;
  if (typeof travel === 'string') return [];
  const staff = eligibleStaff(business, service, q.gender, q.staffId);
  const visit = isSiteVisit(business, service);
  const slots: Slot[] = [];
  for (let m = OPEN; m + service.durationMin <= CLOSE; m += GRID) {
    const startMs = riyadhAt(q.day, m).getTime();
    if (startProblem(service, startMs, now, travel) || (visit && visitProblem(business, service, startMs, calendar))) continue;
    const endMs = startMs + service.durationMin * MIN;
    const staffIds = staff.filter((s) => isFree(s.id, startMs - travel * MIN, endMs + travel * MIN, bookings)).map((s) => s.id);
    if (staffIds.length) slots.push({ start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), staffIds });
  }
  return slots;
}

/** The free staff member (over the service time plus any travel each way) with the fewest active bookings that day, or null. */
export function leastBusy(candidates: PublicStaff[], startMs: number, endMs: number, bookings: StoredBooking[], travelMin = 0): PublicStaff | null {
  const day = riyadhDay(new Date(startMs));
  const load = (s: PublicStaff) => bookings.filter((b) => b.staffId === s.id && isActive(b.status) && riyadhDay(new Date(b.start)) === day).length;
  const free = candidates.filter((s) => isFree(s.id, startMs - travelMin * MIN, endMs + travelMin * MIN, bookings));
  return free.reduce<PublicStaff | null>((best, s) => (best === null || load(s) < load(best) ? s : best), null);
}

// ---------------------------------------------------------------- group bookings (the database's 0034, simplified)

const MAX_PEOPLE = 6;
const isGender = (g: unknown): g is Gender | null => g === null || g === undefined || g === 'male' || g === 'female';

/**
 * The people's services in order, checked as the database does: 'invalid' for a bad arrangement, fewer than 2 or more
 * than 6 people, a malformed person or another business's service; 'group_unavailable' when the business takes no groups.
 */
export function groupServices(q: { businessId: string; arrangement: string; people: { serviceId: string; gender: Gender | null }[] }):
  { business: BusinessDetail; services: Service[] } {
  if (q.arrangement !== 'together' && q.arrangement !== 'sequence') throw new AppError('invalid');
  if (!Array.isArray(q.people) || q.people.length < 2 || q.people.length > MAX_PEOPLE) throw new AppError('invalid');
  if (q.people.some((p) => typeof p !== 'object' || p === null || typeof p.serviceId !== 'string' || !isGender(p.gender))) throw new AppError('invalid');
  const business = BUSINESSES.find((b) => b.id === q.businessId);
  if (!business?.groupBookings) throw new AppError('group_unavailable');
  const services = q.people.map((p) => business.services.find((s) => s.id === p.serviceId));
  if (services.some((s) => !s)) throw new AppError('invalid');
  return { business, services: services as Service[] };
}

/** Each person's start: everyone at once, or each when the previous person's service ends (demo services have no buffer). */
export function groupStarts(services: Service[], startMs: number, arrangement: GroupArrangement): number[] {
  const starts = [startMs];
  for (let i = 1; i < services.length; i++) {
    starts.push(arrangement === 'together' ? startMs : starts[i - 1] + services[i - 1].durationMin * MIN);
  }
  return starts;
}

/** Why a person cannot start then, in the database's words; `grid`: the start must be on the grid. */
function groupTimeProblem(service: Service, startMs: number, now: Date, grid: boolean): AppErrorCode | null {
  const minutes = (startMs - riyadhAt(riyadhDay(new Date(startMs)), 0).getTime()) / MIN;
  if (grid && minutes % GRID !== 0) return 'off_grid';
  if (minutes < OPEN || minutes + service.durationMin > CLOSE) return 'not_on_shift';
  return startMs < now.getTime() + LEAD * MIN ? 'too_soon' : null;
}

/** A different staff member for every person (backtracking), or null. */
function distinctStaff(candidates: string[][]): string[] | null {
  const chosen: string[] = [];
  const pick = (i: number): boolean => {
    if (i === candidates.length) return true;
    for (const id of candidates[i]) {
      if (chosen.includes(id)) continue;
      chosen.push(id);
      if (pick(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  return pick(0) ? [...chosen] : null;
}

/**
 * Places every person: their start and a staff member each (together: all different; one after another: the least
 * busy free one, the same one allowed). The start must be on the grid for everyone together, for the first person one
 * after another. Otherwise the first refusal: the first person nobody can take gives their reason (gender, time),
 * else staff_busy.
 */
export function planGroup(business: BusinessDetail, services: Service[], genders: (Gender | null)[], startMs: number,
  arrangement: GroupArrangement, bookings: StoredBooking[], now: Date): { starts: number[]; staffIds: string[] } | AppErrorCode {
  const starts = groupStarts(services, startMs, arrangement);
  const day = riyadhDay(new Date(startMs));
  const load = (id: string) => bookings.filter((b) => b.staffId === id && isActive(b.status) && riyadhDay(new Date(b.start)) === day).length;
  const candidates: string[][] = [];
  for (const [i, service] of services.entries()) {
    const gender = genders[i];
    const reason = !gender ? 'gender_required' : gender !== service.gender ? 'gender_section'
      : groupTimeProblem(service, starts[i], now, arrangement === 'together' || i === 0);
    const endMs = starts[i] + service.durationMin * MIN;
    const free = reason || !gender ? [] : eligibleStaff(business, service, gender).filter((m) => isFree(m.id, starts[i], endMs, bookings))
      .sort((a, b) => load(a.id) - load(b.id) || a.id.localeCompare(b.id));
    if (free.length === 0) return reason ?? 'staff_busy';
    candidates.push(free.map((m) => m.id));
  }
  const staffIds = arrangement === 'together' ? distinctStaff(candidates) : candidates.map((c) => c[0]);
  return staffIds ? { starts, staffIds } : 'staff_busy';
}

/** The group's starts on the day (Riyadh grid) where every person can be placed. */
export function groupSlotsFor(business: BusinessDetail, services: Service[], genders: (Gender | null)[], day: string,
  arrangement: GroupArrangement, bookings: StoredBooking[], now: Date): string[] {
  const out: string[] = [];
  for (let m = OPEN; m < CLOSE; m += GRID) {
    const startMs = riyadhAt(day, m).getTime();
    if (typeof planGroup(business, services, genders, startMs, arrangement, bookings, now) !== 'string') out.push(new Date(startMs).toISOString());
  }
  return out;
}
