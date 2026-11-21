import { toLatinDigits } from '@/lib/digits';

/** A typed whole number ("٣٠", " 45 ") inside [min, max], or null. */
export function parseWhole(input: string, min: number, max: number): number | null {
  const s = toLatinDigits(input).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

/** A typed price in SAR ("٤٥٫٥", "30", "12.50"): not negative, at most two decimals; else null. */
export function parsePrice(input: string): number | null {
  const s = toLatinDigits(input).trim().replace('٫', '.').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}
