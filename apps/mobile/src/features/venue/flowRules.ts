import type { VenueAvailabilityRow, VenueBooking, VenueBookingInput, VenueDetails, VenuePriceLine } from '@/data/types';
import { toLatinDigits } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';
import type { VenueAttempt, VenueDraft } from '@/state/draft';

export type VenueStep = 'date' | 'session' | 'sections' | 'guests' | 'addons' | 'terms' | 'summary';

/** The steps this venue needs: add-ons and terms only when it has them. */
export const venueSteps = (v: Pick<VenueDetails, 'addons' | 'terms'>): VenueStep[] => [
  'date', 'session', 'sections', 'guests', ...(v.addons.length ? ['addons' as const] : []), ...(v.terms ? ['terms' as const] : []), 'summary',
];

/** The guests as typed (Arabic or Latin digits): a whole number from 1, else null. */
export function parseGuests(s: string): number | null {
  const v = toLatinDigits(s ?? '').trim();
  if (!/^\d{1,5}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 ? n : null;
}

const rowsOf = (rows: VenueAvailabilityRow[], sessionId: string | null) => rows.filter((r) => r.sessionId === sessionId);
/** The chosen sections' rows in the chosen session (only those listed now). */
export const chosenRows = (rows: VenueAvailabilityRow[], d: Pick<VenueDraft, 'sessionId' | 'sectionIds'>) =>
  rowsOf(rows, d.sessionId).filter((r) => d.sectionIds.includes(r.sectionId));
/** How many guests the chosen sections hold together. */
export const capacityOf = (rows: VenueAvailabilityRow[], d: Pick<VenueDraft, 'sessionId' | 'sectionIds'>): number =>
  chosenRows(rows, d).reduce((n, r) => n + r.capacity, 0);
/** The chosen session and sections are all still listed and free on the loaded day. */
export const choiceStillFree = (rows: VenueAvailabilityRow[], d: Pick<VenueDraft, 'sessionId' | 'sectionIds'>): boolean => {
  const mine = chosenRows(rows, d);
  return mine.length === d.sectionIds.length && mine.every((r) => r.free);
};

/** The first step the draft cannot pass yet (rows: the chosen day's availability, once loaded). */
export function firstIncomplete(d: VenueDraft, venue: Pick<VenueDetails, 'terms'>, rows: VenueAvailabilityRow[] | undefined): VenueStep {
  if (!d.day) return 'date';
  if (!d.sessionId) return 'session';
  if (rows && !rowsOf(rows, d.sessionId).some((r) => r.free)) return 'session';
  if (d.sectionIds.length === 0 || (rows && !choiceStillFree(rows, d))) return 'sections';
  const guests = parseGuests(d.guests);
  if (guests === null || (rows && guests > capacityOf(rows, d))) return 'guests';
  if (venue.terms && d.termsId !== venue.terms.id) return 'terms';
  return 'summary';
}

/**
 * The price as the server will work it out: each chosen section's price that day (men's first), then each chosen add-on
 * (by name); null while a section has no price (closed) or is not listed.
 */
export function venueTotal(rows: VenueAvailabilityRow[], venue: Pick<VenueDetails, 'addons'>, d: VenueDraft): { lines: VenuePriceLine[]; total: number } | null {
  const mine = chosenRows(rows, d).sort((a, b) => Number(a.sectionGender === 'female') - Number(b.sectionGender === 'female'));
  const guests = parseGuests(d.guests) ?? 0;
  if (mine.length !== d.sectionIds.length || mine.some((r) => r.price === null)) return null;
  const lines: VenuePriceLine[] = [
    ...mine.map((r): VenuePriceLine => ({ type: 'section', sectionId: r.sectionId, gender: r.sectionGender, priceKind: r.priceKind, amount: r.price as number })),
    ...venue.addons.filter((a) => d.addonIds.includes(a.id)).sort((a, b) => a.nameAr.localeCompare(b.nameAr) || a.id.localeCompare(b.id))
      .map((a): VenuePriceLine => {
        const quantity = a.perGuest ? guests : 1;
        return { type: 'addon', addonId: a.id, nameAr: a.nameAr, nameEn: a.nameEn, unitPrice: a.price, perGuest: a.perGuest, quantity,
          amount: Math.round(a.price * quantity * 100) / 100 };
      }),
  ];
  return { lines, total: Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100 };
}

/** What goes to the server, or null while the draft is not complete. */
export function venueInput(businessId: string, d: VenueDraft, total: number | null): VenueBookingInput | null {
  const guests = parseGuests(d.guests);
  if (!d.day || !d.sessionId || d.sectionIds.length === 0 || guests === null || total === null) return null;
  return { businessId, day: d.day, sessionId: d.sessionId, sectionIds: d.sectionIds, guests, addonIds: d.addonIds, termsId: d.termsId,
    notes: d.notes.trim(), expectedTotal: total };
}

/** Where a refusal sends the customer back to (with fresh data); null: it stays on the summary. */
export function stepForCode(code: AppErrorCode): VenueStep | null {
  if (code === 'section_busy' || code === 'closed' || code === 'unavailable') return 'session';
  if (code === 'too_soon' || code === 'too_far') return 'date';
  if (code === 'over_capacity') return 'guests';
  if (code === 'addon_unavailable') return 'addons';
  if (code === 'terms_required' || code === 'terms_changed') return 'terms';
  if (code === 'price_changed') return 'summary';
  return null;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
const heldSections = (b: VenueBooking) => b.priceLines.flatMap((l) => (l.type === 'section' ? [l.sectionId] : []));
const heldAddons = (b: VenueBooking) => b.priceLines.flatMap((l) => (l.type === 'addon' ? [l.addonId] : []));

/**
 * A lost request turned out to be booked: one of their upcoming bookings at this venue on that date and session, holding
 * exactly the sections asked for (a booking they already held for other sections that night is not it).
 */
export const findExistingVenue = (rows: VenueBooking[], businessId: string, a: VenueAttempt): VenueBooking | undefined =>
  rows.find((b) => b.businessId === businessId && b.day === a.day && b.sessionId === a.sessionId && b.status === 'confirmed'
    && sameIds(heldSections(b), a.sectionIds));

/** Whether what was booked is not what the screen now holds (date, session, sections, guests or add-ons). */
export const bookedDiffers = (b: VenueBooking, input: VenueBookingInput): boolean =>
  b.day !== input.day || b.sessionId !== input.sessionId || !sameIds(heldSections(b), input.sectionIds) || b.guests !== input.guests
  || !sameIds(heldAddons(b), input.addonIds);
