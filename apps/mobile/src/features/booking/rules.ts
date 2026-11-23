import type { BusinessDetail, Gender, Service } from '@/data/types';
import type { AppErrorCode } from '@/lib/errors';
import { NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import type { Draft } from '@/state/draft';

export type Step = 'who' | 'staff' | 'where' | 'time' | 'confirm';
const STEPS: Step[] = ['who', 'staff', 'time', 'confirm'];
const STEPS_WITH_WHERE: Step[] = ['who', 'staff', 'where', 'time', 'confirm'];
export const NOTES_MAX = 500;
export const ADDRESS_MAX = 300;

/** The customer may choose a home visit: the business has them on and the service is offered at home. */
/** Offered only when it can be booked: without the business's location no home time is ever free. */
export const offersHome = (business: BusinessDetail, service: Service): boolean =>
  business.homeVisits && service.homeVisit && business.lat !== null && business.lng !== null;

/** The steps of this booking: "where" only when a home visit is on offer. */
export const stepsFor = (homeOffered: boolean): Step[] => (homeOffered ? STEPS_WITH_WHERE : STEPS);

/** Refusals that are about the place, not the time: the customer goes back to "where". */
const PLACE_CODES: readonly AppErrorCode[] = ['out_of_area', 'no_location', 'home_unavailable', 'address_required'];
export const isPlaceProblem = (code: AppErrorCode): boolean => PLACE_CODES.includes(code);

/** What a home visit still needs: the device location and an address line. */
export function homeErrors(h: Draft['home']): { location?: true; address?: AppErrorCode } {
  const address = h.address.trim();
  return {
    ...(h.lat === null || h.lng === null ? { location: true as const } : null),
    ...(address === '' ? { address: 'address_required' as const } : address.length > ADDRESS_MAX ? { address: 'too_long' as const } : null),
  };
}

/** The Where step is done: at the business, or at home with a location and an address. */
export const whereComplete = (d: Draft): boolean => d.where === 'shop' || Object.keys(homeErrors(d.home)).length === 0;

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

/** Where a returning customer resumes: the first step still missing something, else Confirm. */
export function firstIncomplete(d: Draft, homeOffered = false): Step {
  if (!whoComplete(d)) return 'who';
  if (homeOffered && !whereComplete(d)) return 'where';
  if (d.day === null || d.slot === null) return 'time';
  return 'confirm';
}
