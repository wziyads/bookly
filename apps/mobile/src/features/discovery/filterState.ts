import { toLatinDigits } from '@/lib/digits';

/** Search filters held by the Search screen; city and gender live in the saved browse choice. */
export interface FilterState {
  category: string | null;
  femaleStaff: boolean;
  /** Digits as the customer sees them; may be Arabic-Indic. */
  maxPrice: string;
  day: string | null;
}

export const emptyFilters = (category: string | null): FilterState => ({ category, femaleStaff: false, maxPrice: '', day: null });

/** Keeps only digits (Arabic-Indic or Latin), written as Latin digits. */
export const MAX_PRICE_DIGITS = 6;
export const cleanDigits = (s: string): string => toLatinDigits(s).replace(/[^0-9]/g, '').slice(0, MAX_PRICE_DIGITS);

/** Empty and 0 both mean "no maximum". */
export const maxPriceNumber = (s: string): number | undefined => {
  const n = Number(cleanDigits(s));
  return n > 0 ? n : undefined;
};
