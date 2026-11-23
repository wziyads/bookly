import type { BusinessDetail, Gender, Service } from '@/data/types';
import type { AppErrorCode } from '@/lib/errors';
import { distanceKm } from '@/lib/geo';
import { NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import type { Draft } from '@/state/draft';

export type Step = 'who' | 'pet' | 'staff' | 'where' | 'time' | 'confirm';
export const NOTES_MAX = 500;
export const ADDRESS_MAX = 300;

/** The customer may choose a home visit: the business has them on and the service is offered at home. */
/** Offered only when it can be booked: without the business's location no home time is ever free. */
export const offersHome = (business: BusinessDetail, service: Service): boolean =>
  business.homeVisits && service.homeVisit && business.lat !== null && business.lng !== null;

/**
 * The steps of this booking: "which pet" in place of "who" at a pet clinic; "where" only when a home visit is on offer.
 * A venue's site visit (0043) is a day and a time, then confirm: always the booker's own, received by whoever is free.
 */
export const stepsFor = (homeOffered: boolean, forPet = false, visit = false): Step[] =>
  (visit ? ['time', 'confirm'] : [forPet ? 'pet' : 'who', 'staff', ...(homeOffered ? ['where' as const] : []), 'time', 'confirm']);

/** Refusals that are about the place, not the time: the customer goes back to "where". */
const PLACE_CODES: readonly AppErrorCode[] = ['out_of_area', 'no_location', 'home_unavailable', 'address_required'];
export const isPlaceProblem = (code: AppErrorCode): boolean => PLACE_CODES.includes(code);

/** The business's home-visit area: its location and radius. */
export type HomeArea = Pick<BusinessDetail, 'lat' | 'lng' | 'homeRadiusKm'>;

/**
 * Farther from the business than its radius, measured as the server does (straight line; exactly on the radius is
 * inside). Without the business's location nothing is measured: the server refuses that case itself.
 */
export const outOfArea = (area: HomeArea, lat: number, lng: number): boolean =>
  area.lat !== null && area.lng !== null && distanceKm(area.lat, area.lng, lat, lng) > area.homeRadiusKm;

/** What a home visit still needs: the device location (inside the business's area, when given) and an address line. */
export function homeErrors(h: Draft['home'], area?: HomeArea): { location?: true; area?: 'out_of_area'; address?: AppErrorCode } {
  const address = h.address.trim();
  return {
    ...(h.lat === null || h.lng === null ? { location: true as const }
      : area && outOfArea(area, h.lat, h.lng) ? { area: 'out_of_area' as const } : null),
    ...(address === '' ? { address: 'address_required' as const } : address.length > ADDRESS_MAX ? { address: 'too_long' as const } : null),
  };
}

/** The Where step is done: at the business, or at home with a location (inside the area) and an address. */
export const whereComplete = (d: Draft, area?: HomeArea): boolean => d.where === 'shop' || Object.keys(homeErrors(d.home, area)).length === 0;

/** What is wrong with the guest fields, per field. */
export function guestErrors(g: Draft['guest']): { name?: AppErrorCode; gender?: true; phone?: AppErrorCode } {
  const name = g.name.trim();
  return {
    ...(name === '' ? { name: 'name_required' as const } : name.length > NAME_MAX ? { name: 'too_long' as const } : null),
    ...(g.gender === null ? { gender: true as const } : null),
    ...(g.phone.trim() !== '' && !normalizeSaPhone(g.phone) ? { phone: 'invalid_phone' as const } : null),
  };
}

/** A person can only be booked into the section of their own gender. */
export const sectionProblem = (person: Gender | null, service: Service): 'gender_section' | null =>
  person !== null && person !== service.gender ? 'gender_section' : null;

/** The Who step is done: "me", or a guest with valid fields. */
export const whoComplete = (d: Draft): boolean => d.who === 'me' || Object.keys(guestErrors(d.guest)).length === 0;

/**
 * Where a returning customer resumes: the first step still missing something, else Confirm. `forPet`: a pet clinic;
 * `visit`: a site visit, which asks nobody's name.
 */
export function firstIncomplete(d: Draft, homeOffered = false, area?: HomeArea, forPet = false, visit = false): Step {
  if (!visit && (forPet ? d.petId === null : !whoComplete(d))) return forPet ? 'pet' : 'who';
  if (homeOffered && !whereComplete(d, area)) return 'where';
  if (d.day === null || d.slot === null) return 'time';
  return 'confirm';
}
