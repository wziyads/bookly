import { addDays } from '@/lib/dates';
import { AppError, type AppErrorCode } from '@/lib/errors';

import type {
  Amenity, BookingStatus, VenueAddon, VenueAvailabilityRow, VenueBookingInput, VenuePriceKind, VenuePriceLine, VenueSection, VenueSession,
  VenueTerms, VenueType,
} from './types';
import { AMENITIES, VENUE_TYPES } from './types';

/** The limits 0041 keeps; demo checks the same. */
export const VENUE_LIMITS = {
  capacityMax: 5000, nameMax: 40, activeSessions: 10, sessions: 50, priceMax: 1_000_000,
  addonNameMax: 60, addonPriceMax: 100_000, activeAddons: 30, addons: 100,
  labelMax: 40, overrides: 200, overrideDays: 366, termsMax: 5000, notesMax: 500, bookingLimit: 3, correctionDays: 7,
} as const;

/** A dated price or closure: one session or all (null), one section or all (null); closed has no price. Days are YYYY-MM-DD. */
export interface VenueOverride {
  id: string; startsOn: string; endsOn: string; sessionId: string | null; sectionId: string | null; closed: boolean; price: number | null;
  label: string;
}
/** A session as saved (its "from" price is worked out when read). */
export type StoredVenueSession = Omit<VenueSession, 'fromPrice'>;
/** Everything a venue is configured with, as the demo keeps it (the database has one table for each). */
export interface VenueModel {
  businessId: string; approved: boolean; maxDaysAhead: number; cancelFreeHours: number;
  venueType: VenueType | null; amenities: Amenity[];
  sections: VenueSection[]; sessions: StoredVenueSession[]; overrides: VenueOverride[]; addons: VenueAddon[];
  /** Every version, oldest first; the last is current. */
  terms: VenueTerms[];
}
/** A venue booking as far as the rules need it: who, which sections, when, and its state. */
export interface HeldVenueBooking {
  businessId: string; userId: string | null; sectionIds: string[]; start: string; end: string; status: BookingStatus;
  /** The session and event date, where known (the booker's own bookings): another section of the same night is no clash. */
  sessionId?: string; day?: string;
}

const MIN = 60_000;
const DAY_MS = 86_400_000;
/** The states that hold a section (as the exclusion constraint): a no-show or a cancellation frees it. */
const HOLDING: readonly BookingStatus[] = ['pending_payment', 'confirmed', 'completed'];
const UPCOMING: readonly BookingStatus[] = ['pending_payment', 'confirmed'];
/** Control and direction characters (the database refuses them in names that go into SMS). */
const CONTROL = /[\u0001-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const fail = (code: AppErrorCode): never => { throw new AppError(code); };
const round2 = (n: number) => Math.round(n * 100) / 100;
const isCents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const inRange = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
/** A real YYYY-MM-DD day (never throws on a day the calendar does not have). */
export const isVenueDay = (d: unknown): d is string => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};
const isDay = isVenueDay;
/** A whole-minute wall time "HH:MM". */
export const isWallMinute = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const overlaps = (a: { start: string; end: string }, start: number, end: number) => Date.parse(a.start) < end && Date.parse(a.end) > start;

/** An end not after the start is the next day (equal: 24 hours later). */
export const endsNextDay = (start: string, end: string): boolean => end <= start;

/** A session's start and end (ISO) on a date; Riyadh has no daylight saving time. */
export function venueTimes(day: string, start: string, end: string): { start: string; end: string } {
  const s = Date.parse(`${day}T${start}:00+03:00`);
  const e = Date.parse(`${endsNextDay(start, end) ? addDays(day, 1) : day}T${end}:00+03:00`);
  return { start: new Date(s).toISOString(), end: new Date(e).toISOString() };
}

/** Thursday, Friday and Saturday dates take the weekend price (the plan's call). */
export const isWeekendDay = (day: string): boolean => [4, 5, 6].includes(weekday(day));

/** The lowest base price of a section offered in the session (a capacity and a price), or null. */
export function fromPrice(session: Pick<VenueSession, 'prices'>, sections: VenueSection[]): number | null {
  const offered = session.prices.filter((p) => sections.some((s) => s.id === p.sectionId && s.capacity !== null));
  return offered.length ? Math.min(...offered.map((p) => Math.min(p.weekday, p.weekend))) : null;
}

/**
 * A section's price in a session on a date: closed when any override that applies closes it (a closure wins over any
 * price), else the most specific price override (one session over all sessions, then one section over all sections),
 * else the weekend price on a Thursday, Friday or Saturday, else the weekday price. Null when the section has no base
 * price in the session (it is not offered there).
 */
export function venuePriceOn(m: Pick<VenueModel, 'sessions' | 'overrides'>, sessionId: string, sectionId: string, day: string):
  { price: number | null; kind: VenuePriceKind } | null {
  const base = m.sessions.find((s) => s.id === sessionId)?.prices.find((p) => p.sectionId === sectionId);
  if (!base) return null;
  const o = m.overrides
    .filter((x) => day >= x.startsOn && day <= x.endsOn && (x.sessionId === null || x.sessionId === sessionId)
      && (x.sectionId === null || x.sectionId === sectionId))
    .sort((a, b) => Number(b.closed) - Number(a.closed) || Number(b.sessionId !== null) - Number(a.sessionId !== null)
      || Number(b.sectionId !== null) - Number(a.sectionId !== null))[0];
  if (o?.closed) return { price: null, kind: 'closed' };
  if (o) return { price: o.price, kind: 'override' };
  return isWeekendDay(day) ? { price: base.weekend, kind: 'weekend' } : { price: base.weekday, kind: 'weekday' };
}

/** No booking holds the section at any moment of [start, end). */
export function sectionFree(bookings: HeldVenueBooking[], sectionId: string, start: string, end: string): boolean {
  const s = Date.parse(start);
  const e = Date.parse(end);
  return !bookings.some((b) => HOLDING.includes(b.status) && b.sectionIds.includes(sectionId) && overlaps(b, s, e));
}

/**
 * As _venue_unavailable (0047): a site visit over [start, end) is refused while the venue is held for an event (pending
 * payment, confirmed or completed, any section) or closed: every section with a capacity covered by a closure (one with no
 * section, or one per section) whose day or session hours overlap the visit.
 */
export function venueUnavailable(m: VenueModel, held: HeldVenueBooking[], startMs: number, endMs: number): boolean {
  if (held.some((b) => b.businessId === m.businessId && HOLDING.includes(b.status) && overlaps(b, startMs, endMs))) return true;
  const sections = m.sections.filter((s) => s.capacity !== null).map((s) => s.id);
  if (sections.length === 0) return false;
  const covered = new Set<string>();
  const first = addDays(new Date(startMs).toISOString().slice(0, 10), -2);
  const last = addDays(new Date(endMs - 1).toISOString().slice(0, 10), 1);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    for (const o of m.overrides) {
      if (!o.closed || d < o.startsOn || d > o.endsOn) continue;
      const session = o.sessionId === null ? null : m.sessions.find((x) => x.id === o.sessionId);
      if (session === undefined) continue;
      const w = session === null ? venueTimes(d, '00:00', '00:00') : venueTimes(d, session.start, session.end);
      if (startMs < Date.parse(w.end) && endMs > Date.parse(w.start)) {
        if (o.sectionId === null) return true;
        covered.add(o.sectionId);
      }
    }
  }
  return sections.every((id) => covered.has(id));
}

const genderOrder = (g: string) => (g === 'male' ? 0 : 1);
const offeredSections = (m: VenueModel, session: StoredVenueSession) => m.sections
  .filter((sc) => sc.capacity !== null && session.prices.some((p) => p.sectionId === sc.id))
  .sort((a, b) => genderOrder(a.gender) - genderOrder(b.gender));

/**
 * As venue_availability: each active session on the date with each offered section, the date's price and kind, and
 * whether it is free; `reason` says why not (unavailable: not listed; too_soon: today or earlier; too_far; closed; taken).
 */
export function venueAvailability(m: VenueModel, day: string, bookings: HeldVenueBooking[], today: string): VenueAvailabilityRow[] {
  if (!isDay(day)) fail('invalid');
  const window = !m.approved ? 'unavailable' : day <= today ? 'too_soon' : day > addDays(today, m.maxDaysAhead) ? 'too_far' : null;
  const held = bookings.filter((b) => b.businessId === m.businessId);
  return m.sessions.filter((s) => s.active)
    .sort((a, b) => a.start.localeCompare(b.start) || a.nameAr.localeCompare(b.nameAr) || a.id.localeCompare(b.id))
    .flatMap((s) => {
      const times = venueTimes(day, s.start, s.end);
      return offeredSections(m, s).map((sc): VenueAvailabilityRow => {
        const p = venuePriceOn(m, s.id, sc.id, day) as { price: number | null; kind: VenuePriceKind };
        const reason = window ?? (p.kind === 'closed' ? 'closed' : sectionFree(held, sc.id, times.start, times.end) ? null : 'taken');
        return {
          sessionId: s.id, sessionNameAr: s.nameAr, sessionNameEn: s.nameEn, startTime: s.start, endTime: s.end, start: times.start, end: times.end,
          sectionId: sc.id, sectionGender: sc.gender, capacity: sc.capacity as number, price: p.price, priceKind: p.kind, free: reason === null, reason,
        };
      });
    });
}

/** The price lines and total of a booking: each section's price that date (by section), then each add-on (by name). */
export function venueLines(m: VenueModel, sessionId: string, sectionIds: string[], day: string, guests: number, addonIds: string[]):
  { lines: VenuePriceLine[]; total: number } {
  const sections: VenuePriceLine[] = m.sections.filter((sc) => sectionIds.includes(sc.id))
    .sort((a, b) => genderOrder(a.gender) - genderOrder(b.gender))
    .map((sc) => {
      const p = venuePriceOn(m, sessionId, sc.id, day);
      return { type: 'section', sectionId: sc.id, gender: sc.gender, priceKind: p?.kind ?? 'weekday', amount: p?.price ?? 0 };
    });
  const addons: VenuePriceLine[] = m.addons.filter((a) => addonIds.includes(a.id))
    .sort((a, b) => a.nameAr.localeCompare(b.nameAr) || a.id.localeCompare(b.id))
    .map((a) => {
      const quantity = a.perGuest ? guests : 1;
      return { type: 'addon', addonId: a.id, nameAr: a.nameAr, nameEn: a.nameEn, unitPrice: a.price, perGuest: a.perGuest, quantity, amount: round2(a.price * quantity) };
    });
  const lines = [...sections, ...addons];
  return { lines, total: round2(lines.reduce((sum, l) => sum + l.amount, 0)) };
}

/** The current terms (the newest version), or null when the venue has none. */
export const currentTerms = (m: Pick<VenueModel, 'terms'>): VenueTerms | null => m.terms[m.terms.length - 1] ?? null;

/**
 * As create_venue_booking, in its order: invalid; too_long (notes); unavailable (the venue, then the session); too_soon;
 * too_far; invalid (a section not this venue's); unavailable (no capacity or price); closed; over_capacity;
 * addon_unavailable; terms_required; terms_changed; price_changed; name_required / too_long (the profile's name); then
 * booking_limit (three upcoming at this venue), person_busy (an overlapping venue booking anywhere but another section
 * of this venue's same session and date) and section_busy.
 * `mine`: the booker's venue bookings everywhere; `held`: every booking at this venue.
 */
export function checkVenueBooking(m: VenueModel, input: VenueBookingInput, ctx: {
  name: string; today: string; now: Date; mine: HeldVenueBooking[]; held: HeldVenueBooking[];
}): { start: string; end: string; lines: VenuePriceLine[]; total: number; notes: string; termsId: string | null } {
  const ids = input.sectionIds ?? [];
  if (!isDay(input.day) || !input.sessionId || ids.length === 0 || ids.some((x) => !x) || new Set(ids).size !== ids.length
    || !Number.isInteger(input.guests) || input.guests < 1) fail('invalid');
  const addonIds = input.addonIds ?? [];
  if (!Array.isArray(addonIds) || addonIds.some((x) => typeof x !== 'string' || !x) || new Set(addonIds).size !== addonIds.length) fail('invalid');
  const notes = (input.notes ?? '').trim();
  if ((input.notes ?? '').length > VENUE_LIMITS.notesMax) fail('too_long');

  if (!m.approved) fail('unavailable');
  const session = m.sessions.find((s) => s.id === input.sessionId);
  if (!session?.active) fail('unavailable');
  const s = session as StoredVenueSession;
  if (input.day <= ctx.today) fail('too_soon');
  if (input.day > addDays(ctx.today, m.maxDaysAhead)) fail('too_far');
  const times = venueTimes(input.day, s.start, s.end);

  const sections = ids.map((id) => m.sections.find((sc) => sc.id === id));
  if (sections.some((sc) => !sc)) fail('invalid');
  if (sections.some((sc) => sc!.capacity === null || !s.prices.some((p) => p.sectionId === sc!.id))) fail('unavailable');
  if (ids.some((id) => venuePriceOn(m, s.id, id, input.day)?.kind === 'closed')) fail('closed');
  if (input.guests > sections.reduce((sum, sc) => sum + (sc!.capacity ?? 0), 0)) fail('over_capacity');
  if (addonIds.some((id) => !m.addons.some((a) => a.id === id && a.active))) fail('addon_unavailable');
  const terms = currentTerms(m);
  if (terms && input.termsId === null) fail('terms_required');
  if ((input.termsId ?? null) !== (terms?.id ?? null)) fail('terms_changed');

  const { lines, total } = venueLines(m, s.id, ids, input.day, input.guests, addonIds);
  if (input.expectedTotal !== undefined && input.expectedTotal !== null && Math.abs(input.expectedTotal - total) > 0.001) fail('price_changed');

  const name = (ctx.name ?? '').trim();
  if (!name) fail('name_required');
  if (name.length > 80) fail('too_long');

  const nowMs = ctx.now.getTime();
  const startMs = Date.parse(times.start);
  const endMs = Date.parse(times.end);
  if (ctx.mine.filter((b) => b.businessId === m.businessId && UPCOMING.includes(b.status) && Date.parse(b.start) > nowMs).length >= VENUE_LIMITS.bookingLimit) {
    fail('booking_limit');
  }
  const sameNight = (b: HeldVenueBooking) => b.businessId === m.businessId && b.sessionId === s.id && b.day === input.day;
  if (ctx.mine.some((b) => UPCOMING.includes(b.status) && overlaps(b, startMs, endMs) && !sameNight(b))) fail('person_busy');
  if (ids.some((id) => !sectionFree(ctx.held, id, times.start, times.end))) fail('section_busy');
  return { ...times, lines, total, notes, termsId: terms?.id ?? null };
}

/** Who asks to change a venue booking's state. */
export interface VenueActor { booker: boolean; owner: boolean; staff: boolean }
/**
 * As set_venue_booking_status: forbidden (the customer's cancellation is the booker's, the business's the owner's,
 * completed and no-show the owner's or staff's); a completed/no-show mis-tap corrected within 7 days (too_late;
 * section_busy when a no-show's section was booked again since); otherwise only from confirmed (invalid_transition): the
 * customer before the start (too_late; late inside the free-cancel hours), the owner until the end (too_late after it,
 * 0042), completed or no-show from the start on (too_early). Changes `b` in place.
 */
export function applyVenueStatus<B extends HeldVenueBooking & { lateCancel?: boolean; cancelledAt?: string | null }>(
  b: B, status: BookingStatus, who: VenueActor, now: Date, cancelFreeHours: number, others: HeldVenueBooking[],
): void {
  if (!(who.booker || who.owner || who.staff)
    || (status === 'cancelled_by_customer' && !who.booker)
    || (status === 'cancelled_by_business' && !who.owner)
    || ((status === 'completed' || status === 'no_show') && !(who.owner || who.staff))) fail('forbidden');
  const nowMs = now.getTime();
  const startMs = Date.parse(b.start);
  const done = (s: BookingStatus) => s === 'completed' || s === 'no_show';
  if (done(b.status) && done(status) && status !== b.status) {
    if (nowMs > startMs + VENUE_LIMITS.correctionDays * DAY_MS) fail('too_late');
    if (status === 'completed' && b.sectionIds.some((id) => !sectionFree(others, id, b.start, b.end))) fail('section_busy');
    b.status = status;
    return;
  }
  if (b.status !== 'confirmed' || !['cancelled_by_customer', 'cancelled_by_business', 'completed', 'no_show'].includes(status)) fail('invalid_transition');
  if (status === 'cancelled_by_customer') {
    if (nowMs >= startMs) fail('too_late');
    b.lateCancel = startMs - nowMs < cancelFreeHours * 60 * MIN;
    b.cancelledAt = now.toISOString();
  } else if (status === 'cancelled_by_business') {
    if (nowMs >= Date.parse(b.end)) fail('too_late');
    b.cancelledAt = now.toISOString();
  } else if (nowMs < startMs) {
    fail('too_early');
  }
  b.status = status;
}

// ------------------------------------------------------------------ the owner's config, checked as 0041 does

/** Names as 0041 checks them: name_required (Arabic), too_long (either), then invalid (control or direction characters). */
function cleanNames(ar: string | null | undefined, en: string | null | undefined, max: number): { nameAr: string; nameEn: string } {
  const nameAr = (ar ?? '').trim();
  const nameEn = (en ?? '').trim();
  if (!nameAr) fail('name_required');
  if (nameAr.length > max || nameEn.length > max) fail('too_long');
  if (CONTROL.test(nameAr) || CONTROL.test(nameEn)) fail('invalid');
  return { nameAr, nameEn };
}

/** A section's capacity: a whole number of guests from 1 to 5000 (invalid otherwise). */
export function checkCapacity(capacity: unknown): number {
  if (!Number.isInteger(capacity) || (capacity as number) < 1 || (capacity as number) > VENUE_LIMITS.capacityMax) fail('invalid');
  return capacity as number;
}

/** Venue details: a known type or none, known amenity tags (stored once, sorted). */
export function checkVenueDetails(venueType: unknown, amenities: unknown): { venueType: VenueType | null; amenities: Amenity[] } {
  if (venueType !== null && !(VENUE_TYPES as readonly unknown[]).includes(venueType)) fail('invalid');
  if (!Array.isArray(amenities) || amenities.some((a) => !(AMENITIES as readonly unknown[]).includes(a))) fail('invalid');
  return { venueType: venueType as VenueType | null, amenities: [...new Set(amenities as Amenity[])].sort() };
}

export interface VenueSessionInput { id?: string; nameAr: string; nameEn: string; start: string; end: string; active?: boolean }
/** As save_venue_session: name_required, too_long (40), invalid (control characters, not whole-minute times). */
export function checkSession(input: VenueSessionInput): { nameAr: string; nameEn: string; start: string; end: string; active: boolean } {
  const { nameAr, nameEn } = cleanNames(input.nameAr, input.nameEn, VENUE_LIMITS.nameMax);
  if (!isWallMinute(input.start) || !isWallMinute(input.end)) fail('invalid');
  return { nameAr, nameEn, start: input.start, end: input.end, active: input.active ?? true };
}

/** As save_venue_prices: both null removes; otherwise both 0 to 1,000,000 SAR with at most two decimals. */
export function checkPrices(weekday: number | null, weekend: number | null): { weekday: number; weekend: number } | null {
  if (weekday === null && weekend === null) return null;
  if (!inRange(weekday, 0, VENUE_LIMITS.priceMax) || !inRange(weekend, 0, VENUE_LIMITS.priceMax) || !isCents(weekday) || !isCents(weekend)) fail('invalid');
  return { weekday: weekday as number, weekend: weekend as number };
}

export interface VenueOverrideInput {
  id?: string; startsOn: string; endsOn: string; sessionId: string | null; sectionId: string | null; closed: boolean; price: number | null; label?: string;
}
/** As save_venue_override (before the overlap check): invalid, then too_long for a label over 40. */
export function checkOverride(input: VenueOverrideInput, known: { sessions: string[]; sections: string[] }): Omit<VenueOverride, 'id'> {
  const label = (input.label ?? '').trim();
  const span = isDay(input.startsOn) && isDay(input.endsOn) ? (Date.parse(input.endsOn) - Date.parse(input.startsOn)) / DAY_MS : -1;
  if (span < 0 || span > VENUE_LIMITS.overrideDays || typeof input.closed !== 'boolean'
    || (input.sessionId !== null && !known.sessions.includes(input.sessionId))
    || (input.sectionId !== null && !known.sections.includes(input.sectionId))
    || (input.closed && input.price !== null)
    || (!input.closed && (!inRange(input.price, 0, VENUE_LIMITS.priceMax) || !isCents(input.price as number)))
    || CONTROL.test(label)) fail('invalid');
  if (label.length > VENUE_LIMITS.labelMax) fail('too_long');
  return { startsOn: input.startsOn, endsOn: input.endsOn, sessionId: input.sessionId, sectionId: input.sectionId, closed: input.closed,
    price: input.closed ? null : input.price, label };
}
/** Two overrides of the same session and section scope never share a date (overlap). */
export const overridesClash = (a: Omit<VenueOverride, 'id'>, b: Omit<VenueOverride, 'id'>): boolean =>
  a.sessionId === b.sessionId && a.sectionId === b.sectionId && a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;

export interface VenueAddonInput { id?: string; nameAr: string; nameEn: string; price: number; perGuest: boolean; active?: boolean }
/** As save_venue_addon: name_required, too_long (60), invalid (control characters, a price outside 0–100,000). */
export function checkAddon(input: VenueAddonInput): Omit<VenueAddon, 'id'> {
  const { nameAr, nameEn } = cleanNames(input.nameAr, input.nameEn, VENUE_LIMITS.addonNameMax);
  if (!inRange(input.price, 0, VENUE_LIMITS.addonPriceMax) || !isCents(input.price) || typeof input.perGuest !== 'boolean') fail('invalid');
  return { nameAr, nameEn, price: input.price, perGuest: input.perGuest, active: input.active ?? true };
}

/** As publish_venue_terms: the text trimmed of spaces and line breaks; body_required; too_long over 5000. */
export function checkTerms(body: string): string {
  const v = (body ?? '').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (!v) fail('body_required');
  if (v.length > VENUE_LIMITS.termsMax) fail('too_long');
  return v;
}

/** The sessions as a page shows them: by start time, each with its "from" price from the offered sections. */
export const withFromPrice = (sessions: StoredVenueSession[], sections: VenueSection[]): VenueSession[] =>
  sessions.map((s) => ({ ...s, prices: s.prices.map((p) => ({ ...p })), fromPrice: fromPrice(s, sections) }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.nameAr.localeCompare(b.nameAr) || a.id.localeCompare(b.id));
