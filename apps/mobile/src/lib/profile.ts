import type { Profile } from '@/data/types';

/** A customer can book once the profile has a name, a gender and recorded consent. */
export const profileComplete = (p: Profile): boolean => p.fullName.trim() !== '' && p.gender !== null && p.consentedAt !== null;
