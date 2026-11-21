import type { Gender, Service } from '@/data/types';
import type { AppErrorCode } from '@/lib/errors';
import { NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import type { Draft } from '@/state/draft';

export type Step = 'who' | 'staff' | 'time' | 'confirm';
export const STEPS: Step[] = ['who', 'staff', 'time', 'confirm'];
export const NOTES_MAX = 500;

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
export function firstIncomplete(d: Draft): Step {
  if (!whoComplete(d)) return 'who';
  if (d.day === null || d.slot === null) return 'time';
  return 'confirm';
}
