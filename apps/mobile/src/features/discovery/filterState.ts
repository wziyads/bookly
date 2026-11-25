import { HOME_VISIT_CATEGORIES, VENUE } from '@/data/types';
import { addDays, dayChips, riyadhDay } from '@/lib/dates';
import { toLatinDigits } from '@/lib/digits';

/** Search filters held by the Search screen; city and gender live in the saved browse choice. */
export interface FilterState {
  category: string | null;
  femaleStaff: boolean;
  /** Digits as the customer sees them; may be Arabic-Indic. */
  maxPrice: string;
  day: string | null;
  district: string | null;
  /** The city whose district list the district was chosen from; a district is searched only with that city. */
  districtCity: string | null;
  homeVisit: boolean;
  minRating: number | null;
}

export const emptyFilters = (category: string | null): FilterState => ({ category, femaleStaff: false, maxPrice: '', day: null, district: null, districtCity: null, homeVisit: false, minRating: null });

/** Home visits can be filtered for all categories and for those that may turn them on. */
export const homeVisitOffered = (category: string | null): boolean =>
  category === null || (HOME_VISIT_CATEGORIES as readonly string[]).includes(category);

/** The minimum ratings the filter offers, besides any rating. */
export const RATING_CHOICES = [4, 4.5] as const;

/** Keeps only digits (Arabic-Indic or Latin), written as Latin digits. */
export const MAX_PRICE_DIGITS = 6;
export const cleanDigits = (s: string): string => toLatinDigits(s).replace(/[^0-9]/g, '').slice(0, MAX_PRICE_DIGITS);

/** Venues book up to a year ahead (a new venue's window; the server checks each venue's own), from tomorrow. */
export const VENUE_SEARCH_DAYS = 365;
/** Other categories: the chips' days from today, as before. */
const SEARCH_DAYS = 60;

/** The days the filter offers for a category: venues from tomorrow to a year ahead, the others the chips from today. */
export function dayOffered(day: string, category: string | null, now: Date): boolean {
  if (category === VENUE) {
    const today = riyadhDay(now);
    return day > today && day <= addDays(today, VENUE_SEARCH_DAYS);
  }
  return dayChips(now, SEARCH_DAYS).includes(day);
}
export const searchDayChips = (now: Date): string[] => dayChips(now, SEARCH_DAYS);
/** The server finds venues free on a day for anyone (an event has guests of both); every other category needs a gender. */
export const dayNeedsGender = (category: string | null): boolean => category !== VENUE;

/** Empty and 0 both mean "no maximum". */
export const maxPriceNumber = (s: string): number | undefined => {
  const n = Number(cleanDigits(s));
  return n > 0 ? n : undefined;
};
